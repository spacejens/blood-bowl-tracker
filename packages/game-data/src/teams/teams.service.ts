import type {
  ExternalId,
  ResolveResult,
  TeamEra,
  UpsertTeam,
} from '@blood-bowl-tracker/api-contract';
import type { Db, Team } from '@blood-bowl-tracker/db';
import {
  and,
  DB,
  eq,
  inArray,
  isUniqueViolationOn,
  teamEraExternalIds,
  teamEras,
  teamExternalIds,
  teams,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { resolveByExternalIds } from '../shared/resolve-by-external-ids';
import { resolveExistingByExternalIds } from '../shared/resolve-existing-by-external-ids';
import { insertMissingExternalIds } from '../shared/sync-external-ids';
import { upsertByExternalIds } from '../shared/upsert-by-external-ids';
import { UpsertConflictError } from '../shared/upsert-conflict-error';
import { TeamNameCasingService } from './team-name-casing.service';

/** SQL name of `teamEraExternalIds`, as Postgres reports it in a violation. */
const TEAM_ERA_EXTERNAL_IDS_TABLE = 'team_eras_external_ids';

export class TeamUpsertConflictError extends UpsertConflictError {}

export interface TeamWithEras extends Team {
  eras: TeamEra[];
}

@Injectable()
export class TeamsService {
  private readonly logger = new Logger(TeamsService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly nameCasing: TeamNameCasingService,
  ) {}

  async upsert(
    data: UpsertTeam,
  ): Promise<{ team: TeamWithEras; created: boolean }> {
    const { row: team, created } = await upsertByExternalIds<
      typeof teams,
      typeof teamExternalIds
    >({
      db: this.db,
      entityTable: teams,
      entityIdColumn: teams.id,
      values: {
        // A team's name is curated by tools/import-manual once the row
        // exists; only an upsert that says so may overwrite it.
        ...(data.renameExisting === true ? { name: data.name } : {}),
        raceId: data.raceId,
        coachId: data.coachId,
      },
      // `values` wins over this when it holds a name too, so a curated name
      // is stored exactly as written, also when it creates the team.
      createOnlyValues: {
        name:
          data.name === undefined
            ? undefined
            : this.nameCasing.normalize(data.name),
      },
      externalIdTable: teamExternalIds,
      ownerIdColumn: teamExternalIds.teamId,
      externalSystemIdColumn: teamExternalIds.externalSystemId,
      externalIdColumn: teamExternalIds.externalId,
      externalIds: data.externalIds,
      ConflictErrorClass: TeamUpsertConflictError,
      entityLabelPlural: 'teams',
      buildExternalIdRow: (teamId, externalId) => ({ teamId, ...externalId }),
    });

    const eras = await this.syncEras(team.id, data.eras);
    await this.syncEraExternalIds(eras, data);
    return { team: { ...team, eras }, created };
  }

  /**
   * Resolve one external-id pair to the team that already declares it. The
   * read-only half of what `upsert` does internally, exposed on its own so a
   * caller can reference a team imported in an earlier run, phase or tool.
   */
  async resolve(externalId: ExternalId): Promise<ResolveResult> {
    const results = await this.resolveBatch([externalId]);
    return results.at(0) ?? { found: false };
  }

  resolveBatch(externalIds: readonly ExternalId[]): Promise<ResolveResult[]> {
    return resolveByExternalIds({
      db: this.db,
      externalIdTable: teamExternalIds,
      ownerIdColumn: teamExternalIds.teamId,
      externalSystemIdColumn: teamExternalIds.externalSystemId,
      externalIdColumn: teamExternalIds.externalId,
      externalIds,
    });
  }

  /**
   * The team era linking `teamId` to `eraId`, or undefined when the team was
   * never imported under that era. How a match import resolves a
   * participating team, known by its source's team id, to the team era it
   * played the match as.
   */
  async findTeamEraId(
    teamId: number,
    eraId: number,
  ): Promise<number | undefined> {
    const rows = await this.db
      .select({ id: teamEras.id })
      .from(teamEras)
      .where(and(eq(teamEras.teamId, teamId), eq(teamEras.eraId, eraId)));
    return rows[0]?.id;
  }

  /**
   * Every external id each of `teamIds` stores under `externalSystemId`, by
   * team id, in one query; a team storing none is absent from the map. How a
   * match import learns every id a team it already resolved is known by.
   */
  async findExternalIds(
    teamIds: readonly number[],
    externalSystemId: number,
  ): Promise<Map<number, string[]>> {
    const byTeamId = new Map<number, string[]>();
    if (teamIds.length === 0) {
      return byTeamId;
    }
    const rows = await this.db
      .select({
        teamId: teamExternalIds.teamId,
        externalId: teamExternalIds.externalId,
      })
      .from(teamExternalIds)
      .where(
        and(
          eq(teamExternalIds.externalSystemId, externalSystemId),
          inArray(teamExternalIds.teamId, [...teamIds]),
        ),
      )
      .orderBy(teamExternalIds.teamId, teamExternalIds.externalId);
    for (const { teamId, externalId } of rows) {
      byTeamId.set(teamId, [...(byTeamId.get(teamId) ?? []), externalId]);
    }
    return byTeamId;
  }

  private async syncEras(teamId: number, eraIds: number[]): Promise<TeamEra[]> {
    const existing = await this.db
      .select({ id: teamEras.id, eraId: teamEras.eraId })
      .from(teamEras)
      .where(eq(teamEras.teamId, teamId));

    const existingEraIds = new Set(existing.map((r) => r.eraId));
    const toInsert = eraIds.filter((eraId) => !existingEraIds.has(eraId));

    if (toInsert.length === 0) {
      return existing;
    }

    const inserted = await this.db
      .insert(teamEras)
      .values(toInsert.map((eraId) => ({ teamId, eraId })))
      .returning({ id: teamEras.id, eraId: teamEras.eraId });

    return [...existing, ...inserted];
  }

  /**
   * Attaches `eraExternalIds` to the team era of each era in the call's
   * `eras` (the contract allows them only with exactly one). Like `syncEras`
   * it runs after the team's own transaction.
   */
  private async syncEraExternalIds(
    rows: readonly TeamEra[],
    data: Pick<UpsertTeam, 'eras' | 'eraExternalIds'>,
  ): Promise<void> {
    const externalIds = data.eraExternalIds ?? [];
    if (externalIds.length === 0) {
      return;
    }
    for (const eraId of data.eras) {
      const teamEra = rows.find((row) => row.eraId === eraId);
      if (teamEra !== undefined) {
        await this.syncTeamEraExternalIds(teamEra.id, externalIds);
      }
    }
  }

  /**
   * Inserts the ids `teamEraId` lacks. The link is cosmetic, so an id already
   * attached to another team era (TP ids can be shared, e.g. run-wide alias
   * ids) is skipped with a warning, neither moved nor a reason to fail the
   * team import. That includes an id another import attached between the
   * lookup and the insert: the unique violation fails the whole batch, so the
   * ids are then retried one at a time and only the conflicting ones skipped,
   * keeping the rest. Any other insert error propagates.
   */
  private async syncTeamEraExternalIds(
    teamEraId: number,
    externalIds: readonly ExternalId[],
  ): Promise<void> {
    try {
      await this.insertTeamEraExternalIds(teamEraId, externalIds);
    } catch (error) {
      if (!isUniqueViolationOn(error, TEAM_ERA_EXTERNAL_IDS_TABLE)) {
        throw error;
      }
      for (const externalId of externalIds) {
        await this.insertRacedTeamEraExternalId(teamEraId, externalId);
      }
    }
  }

  private async insertRacedTeamEraExternalId(
    teamEraId: number,
    externalId: ExternalId,
  ): Promise<void> {
    try {
      await this.insertTeamEraExternalIds(teamEraId, [externalId]);
    } catch (error) {
      if (!isUniqueViolationOn(error, TEAM_ERA_EXTERNAL_IDS_TABLE)) {
        throw error;
      }
      this.logger.warn(
        `Skipping team era external id ${externalId.externalSystemId}/${externalId.externalId} for team era ${teamEraId}: another import attached it to a different team era first`,
      );
    }
  }

  private async insertTeamEraExternalIds(
    teamEraId: number,
    externalIds: readonly ExternalId[],
  ): Promise<void> {
    const { existingRows } = await resolveExistingByExternalIds({
      db: this.db,
      externalIdTable: teamEraExternalIds,
      ownerIdColumn: teamEraExternalIds.teamEraId,
      externalSystemIdColumn: teamEraExternalIds.externalSystemId,
      externalIdColumn: teamEraExternalIds.externalId,
      externalIds,
    });
    for (const row of existingRows) {
      if (row.ownerId !== teamEraId) {
        this.logger.warn(
          `Skipping team era external id ${row.externalSystemId}/${row.externalId} for team era ${teamEraId}: it already belongs to team era ${row.ownerId}`,
        );
      }
    }
    await insertMissingExternalIds({
      db: this.db,
      externalIdTable: teamEraExternalIds,
      existingRows,
      externalIds,
      buildRow: (externalId) => ({ teamEraId, ...externalId }),
    });
  }
}

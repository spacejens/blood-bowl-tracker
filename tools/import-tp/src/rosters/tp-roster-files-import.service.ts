import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT } from '@blood-bowl-tracker/api-client';
import type {
  TpImportedPlayer,
  TpMatchEmbeddedPlayer,
  TpRosterImportResult,
  UnspentSppSnapshot,
} from '@blood-bowl-tracker/api-contract';
import type {
  ImportError,
  ImportResult,
  TpPlayerSppReading,
} from '@blood-bowl-tracker/import';
import {
  ImportResultService,
  ImportRunnerService,
  RosterCopyPrecedenceService,
  TpPlayerFreshnessService,
} from '@blood-bowl-tracker/import';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Inject, Injectable } from '@nestjs/common';

import type { RosterEntry } from '../source/roster-collection.service';

/** Options for {@link TpRosterFilesImportService.importRosterFiles}. */
export interface ImportRosterFilesOptions {
  rosters: RosterEntry[];
  /**
   * Players seen only in match snapshots, by team key (TpIdShapeService's
   * `teamKey`, from main.ts): a team's numeric id, else its old numeric id,
   * else its UUID, so a team's snapshots from either format are found.
   */
  matchEmbeddedPlayersByRosterId: Map<string, TpMatchEmbeddedPlayer[]>;
  /**
   * Each UUID's old numeric id (TpIdShapeService's `legacyIdsByUuid`), built
   * once in main.ts from every roster copy and match side, so every copy of a
   * team and its match snapshots get the same team key.
   */
  legacyIdsByUuid: ReadonlyMap<string, string>;
}

/** What importing every roster file did, plus what later steps resolve by. */
export interface RosterFilesImportOutcome {
  teamResult: ImportResult;
  playerResult: ImportResult;
  /** DB player id by TP `lineUps[].id`, for the match-events step. */
  playerIdsByLineUpId: Map<number, number>;
  /** Players this run inserted, for the lasting-injury history backfill. */
  insertedPlayerIds: number[];
  /**
   * The career SPP total TP reports per DB player id, the highest across
   * every roster import of the player, for the reported-adjustments step.
   */
  reportedSppTotalsByPlayerId: Map<number, number>;
  /**
   * TP's unspent figure with the total from the same roster entry, per DB
   * player id, from the import that reported the highest such total.
   */
  unspentSppSnapshotsByPlayerId: Map<number, UnspentSppSnapshot>;
}

/** The one copy sent for an (era, team key) bucket. */
interface DistinctRosterCopy {
  entry: RosterEntry;
  /** Every distinct TP id the bucket's copies were read under. */
  bucketTpIds: string[];
}

@Injectable()
export class TpRosterFilesImportService {
  constructor(
    @Inject(API_CLIENT) private readonly client: ApiClient,
    private readonly importRunner: ImportRunnerService,
    private readonly importResults: ImportResultService,
    private readonly precedence: RosterCopyPrecedenceService,
    private readonly ids: TpIdShapeService,
    private readonly freshness: TpPlayerFreshnessService,
  ) {}

  /**
   * Imports every roster file through `tpRosters.import`: its raw content,
   * the era its directory belongs to, and the roster's match-snapshot-only
   * players, plus a UUID roster's old numeric id from the run-wide alias
   * map and every other id the team is known by: those its dropped copies
   * were read under and every UUID the alias map ties to it. The
   * server parses the roster and upserts the team and its
   * players. A roster file appears under every competition its team played
   * in, so each (era, team) pair is sent once, from the freshest copy; a team
   * is told by its team key, so a copy read under its numeric id and one read
   * under its UUID count as the same team. A team
   * seen under several eras is imported once per era; the server's era sync
   * only ever adds, so its team eras accumulate across those calls.
   */
  async importRosterFiles({
    rosters,
    matchEmbeddedPlayersByRosterId,
    legacyIdsByUuid,
  }: ImportRosterFilesOptions): Promise<RosterFilesImportOutcome> {
    const teamErrors: ImportError[] = [];
    const seenTeamErrors = new Set<string>();
    const playerErrors: ImportError[] = [];
    const seenPlayerErrors = new Set<string>();
    let teamsImported = 0;
    let playersImported = 0;
    const playerIdsByLineUpId = new Map<number, number>();
    const insertedPlayerIds: number[] = [];
    const reportedSppTotalsByPlayerId = new Map<number, number>();
    const unspentSppSnapshotsByPlayerId = new Map<number, UnspentSppSnapshot>();

    const uuidsByLegacyId = this.uuidsByLegacyId(legacyIdsByUuid);
    for (const { entry, bucketTpIds } of this.distinctByEraAndRoster(
      rosters,
      legacyIdsByUuid,
    )) {
      const rosterId = entry.roster.id;
      const legacyTpId = legacyIdsByUuid.get(rosterId);
      const teamKey = this.ids.teamKey(rosterId, legacyIdsByUuid);
      // Every other id the team is known by: those its dropped copies were
      // read under, and every UUID the alias map ties to its key, even one
      // seen only on a match side, so each still resolves to the team the
      // chosen copy imports. Only the first kind belongs to this era's
      // roster; the alias map spans every era, so its UUIDs may name another
      // era's roster and stay team-level.
      const notOwnId = (id: string) => id !== rosterId && id !== legacyTpId;
      const eraAliasTpIds = [...new Set(bucketTpIds)].filter(notOwnId);
      const aliasTpIds = [
        ...new Set([...bucketTpIds, ...(uuidsByLegacyId.get(teamKey) ?? [])]),
      ].filter(notOwnId);
      const outcome: TpRosterImportResult | undefined =
        await this.importRunner.recordUpsertResult({
          upsert: () =>
            this.client.tpRosters.import({
              roster: entry.content,
              era: entry.era,
              // spp_total is written by the reported-adjustments step, its
              // only writer in this run.
              deferSppTotal: true,
              // The run-wide old id, so the team keeps it as an external id
              // even when the copy sent names none, or names another.
              ...(legacyTpId === undefined ? {} : { legacyTpId }),
              ...(aliasTpIds.length === 0 ? {} : { aliasTpIds }),
              ...(eraAliasTpIds.length === 0 ? {} : { eraAliasTpIds }),
              matchEmbeddedPlayers:
                matchEmbeddedPlayersByRosterId.get(teamKey) ?? [],
            }),
          item: { rosterId, era: entry.era },
          errors: teamErrors,
          buildErrorMessage: (err) =>
            `Failed to import roster ${rosterId} (era "${entry.era}"): ${err instanceof Error ? err.message : String(err)}`,
        });
      if (outcome === undefined) {
        continue;
      }
      teamsImported += outcome.team.imported;
      this.pushDistinct(teamErrors, seenTeamErrors, outcome.team.errors);
      playersImported += outcome.players.imported;
      this.pushDistinct(playerErrors, seenPlayerErrors, outcome.players.errors);
      for (const player of outcome.importedPlayers) {
        playerIdsByLineUpId.set(player.lineUpId, player.playerId);
        reportedSppTotalsByPlayerId.set(
          player.playerId,
          Math.max(
            reportedSppTotalsByPlayerId.get(player.playerId) ?? 0,
            player.reportedSppTotal,
          ),
        );
        this.keepFresherSnapshot(unspentSppSnapshotsByPlayerId, player);
        if (player.created) {
          insertedPlayerIds.push(player.playerId);
        }
      }
    }

    return {
      teamResult: this.importResults.result({
        imported: teamsImported,
        errors: teamErrors,
      }),
      playerResult: this.importResults.result({
        imported: playersImported,
        errors: playerErrors,
      }),
      playerIdsByLineUpId,
      insertedPlayerIds,
      reportedSppTotalsByPlayerId,
      unspentSppSnapshotsByPlayerId,
    };
  }

  /** Keeps the fresher snapshot, the later one on a full tie. */
  private keepFresherSnapshot(
    snapshots: Map<number, UnspentSppSnapshot>,
    player: TpImportedPlayer,
  ): void {
    const candidate = player.unspentSppSnapshot;
    if (candidate === undefined) {
      return;
    }
    const known = snapshots.get(player.playerId);
    if (
      this.freshness.isFresher(
        this.reading(candidate),
        known === undefined ? undefined : this.reading(known),
      )
    ) {
      snapshots.set(player.playerId, candidate);
    }
  }

  private reading(snapshot: UnspentSppSnapshot): TpPlayerSppReading {
    return {
      sppTotal: snapshot.snapshotSppTotal,
      unspentSpp: snapshot.unspentSpp,
    };
  }

  /**
   * Appends each error unless an identical one (same item and message) was
   * already recorded. A single misconfigured era, or a mercenary position
   * with no curated row, is reported once per `tpRosters.import` call, so
   * without this an ambiguous era with N rosters would repeat its error N
   * times in the run's summary.
   */
  private pushDistinct(
    target: ImportError[],
    seen: Set<string>,
    errors: ImportError[],
  ): void {
    for (const error of errors) {
      const key = JSON.stringify([error.item, error.message]);
      if (!seen.has(key)) {
        seen.add(key);
        target.push(error);
      }
    }
  }

  /** Every UUID the alias map gives an old numeric id, by that id. */
  private uuidsByLegacyId(
    legacyIdsByUuid: ReadonlyMap<string, string>,
  ): Map<string, string[]> {
    const byLegacyId = new Map<string, string[]>();
    for (const [uuid, legacyId] of legacyIdsByUuid) {
      byLegacyId.set(legacyId, [...(byLegacyId.get(legacyId) ?? []), uuid]);
    }
    return byLegacyId;
  }

  /**
   * One copy per (era, team key): import-shared's roster-copy precedence.
   * On a tie, a copy stating its players' characteristic modifiers, the
   * current TP data format, goes before one without them; else the first
   * seen. Each comes with every distinct TP id its bucket's copies were read
   * under, in first-seen order.
   */
  private distinctByEraAndRoster(
    rosters: RosterEntry[],
    legacyIdsByUuid: ReadonlyMap<string, string>,
  ): DistinctRosterCopy[] {
    const byKey = new Map<string, RosterEntry[]>();
    for (const entry of rosters) {
      const teamKey = this.ids.teamKey(entry.roster.id, legacyIdsByUuid);
      const key = `${entry.era}\t${teamKey}`;
      const bucket = byKey.get(key);
      if (bucket === undefined) {
        byKey.set(key, [entry]);
      } else {
        bucket.push(entry);
      }
    }
    return byKey
      .values()
      .map((copies) => {
        const bucketTpIds = [...new Set(copies.map(({ roster }) => roster.id))];
        const tied = this.precedence.newest({
          copies,
          finishedAt: (entry) => entry.roster.lastMatchFinishedAt,
          ties: 'all',
        });
        const entry =
          tied.find(({ roster }) => this.statesModifiers(roster)) ?? tied[0];
        if (entry === undefined) {
          throw new Error(
            `No roster copy was chosen among those read as ${bucketTpIds.join(', ')}.`,
          );
        }
        return { entry, bucketTpIds };
      })
      .toArray();
  }

  private statesModifiers(roster: RosterEntry['roster']): boolean {
    return roster.players.some(
      (player) => player.characteristicModifiers !== undefined,
    );
  }
}

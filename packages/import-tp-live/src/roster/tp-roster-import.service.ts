import type {
  ImportError,
  TeamEra,
  TpMatchEmbeddedPlayer,
  TpRosterImportResult,
} from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import type { TpRoster } from '@blood-bowl-tracker/parse-tp';
import { RosterParserService } from '@blood-bowl-tracker/parse-tp';
import { Injectable } from '@nestjs/common';

import { TpJourneymanService } from './players/tp-journeyman.service';
import { TpMercenaryRaceErasSyncService } from './players/tp-mercenary-race-eras-sync.service';
import { TpRosterPlayerSkillsService } from './players/tp-roster-player-skills.service';
import { TpRosterPlayersImportService } from './players/tp-roster-players-import.service';
import { TpTeamUpsertService } from './team/tp-team-upsert.service';
import { TpRosterContextService } from './tp-roster-context.service';

/** Options for {@link TpRosterImportService.importRoster}. */
export interface ImportRosterOptions {
  roster: TpRoster;
  /** The era to import the team under, by name. */
  era: string;
  /** The name TP's external system is registered under. */
  externalSystemName: string;
  /** This roster's players seen only in match snapshots (bulk import only). */
  matchEmbeddedPlayers?: TpMatchEmbeddedPlayer[];
  /**
   * The roster's raw TP JSON. When given, each roster player's own skills
   * (starting and gained) are synced once the players are imported, naming
   * skills from the skill masters this content embeds. The live import and
   * `importRawRoster` (the bulk `tpRosters.import` path) both pass it.
   */
  rawContent?: unknown;
  /**
   * When true, the players' `spp_total` is left alone: the caller writes it
   * afterwards through `players.syncReportedSppAdjustments`, from the
   * `reportedSppTotal` this import returns.
   */
  deferSppTotal?: boolean;
  /**
   * When true, a player's new advancements are sent with a confirmed order
   * where one is known. Only the live import passes true: it runs right
   * after a match, so an advancement not stored before is known to come
   * after every stored one.
   */
  confirmNewAdvancements?: boolean;
  /**
   * The team's old numeric id: from the bulk import's run-wide alias map
   * (`tpRosters.import`'s `legacyTpId`), or the numeric id the live import
   * fetched a UUID roster by. Left out, the roster's own image file names
   * the old id.
   */
  legacyTpId?: string;
  /** Other TP ids the team is known by (`tpRosters.import`'s `aliasTpIds`). */
  aliasTpIds?: string[];
  /**
   * The subset of `aliasTpIds` that belong to this roster's era
   * (`tpRosters.import`'s `eraAliasTpIds`).
   */
  eraAliasTpIds?: string[];
}

/** Options for {@link TpRosterImportService.importRawRoster}. */
export interface ImportRawRosterOptions extends Omit<
  ImportRosterOptions,
  'roster' | 'rawContent'
> {
  /** One TP roster exactly as TP's API returns it. */
  content: unknown;
}

/**
 * What {@link TpRosterImportService.importRoster} did: the
 * `tpRosters.import` result plus the team era the players were imported
 * into, by its numeric ids, which the live match import needs to attach
 * induced star players to the right team and era. Not part of the RPC
 * contract; `importRawRoster` declares only the contract's result.
 */
export interface TpRosterImportOutcome extends TpRosterImportResult {
  /**
   * The team era for the import's era (`id` is `team_eras.id`, `eraId` is
   * `eras.id`); undefined when the team, or that team era, was not imported.
   */
  teamEra: TeamEra | undefined;
}

/**
 * Imports one TP team and its players straight into the database: the
 * shared core of the live import (TpLiveTeamImportService) and the
 * `tpRosters.import` procedure tools/import-tp's bulk run calls once per
 * roster file. A team needs no competition: TP's roster data carries none,
 * and the team is a complete entity on its own. Every failure is reported in
 * the returned results rather than thrown, except an unexpected database
 * error, which propagates to the caller.
 */
@Injectable()
export class TpRosterImportService {
  constructor(
    private readonly rosterParser: RosterParserService,
    private readonly rosterContext: TpRosterContextService,
    private readonly teamUpsert: TpTeamUpsertService,
    private readonly playersImport: TpRosterPlayersImportService,
    private readonly mercenaryRaceEras: TpMercenaryRaceErasSyncService,
    private readonly playerSkills: TpRosterPlayerSkillsService,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
    private readonly journeymen: TpJourneymanService,
  ) {}

  /** {@link importRoster}, for roster JSON not parsed yet. */
  async importRawRoster({
    content,
    ...options
  }: ImportRawRosterOptions): Promise<TpRosterImportResult> {
    let roster: TpRoster;
    try {
      roster = this.rosterParser.parse(content);
    } catch (error) {
      return this.notImported([
        this.importResults.error({
          item: { era: options.era },
          message: `Could not parse TP roster: ${this.recorder.messageOf(error)}`,
        }),
      ]);
    }
    const { teamEra: _teamEra, ...result } = await this.importRoster({
      roster,
      rawContent: content,
      ...options,
    });
    return result;
  }

  /**
   * Resolves the import's context, upserts the team under the era, then
   * upserts its players into that team era, records where its mercenary
   * hires' positions may be fielded (TpMercenaryRaceErasSyncService) and,
   * when `rawContent` is given, syncs their skills. Loner's skill masters,
   * read from `rawContent`, let a roster entry's journeyman marker follow
   * whether it lists Loner, and keep a journeyman's gained Loner out of the
   * skills sync. Nothing is imported when
   * the context cannot be resolved, and the players (and their skills) are
   * skipped when the team was not imported. A skill gap is reported on the
   * players result and never un-imports a player.
   */
  async importRoster({
    roster,
    era,
    externalSystemName,
    matchEmbeddedPlayers = [],
    rawContent,
    deferSppTotal,
    confirmNewAdvancements,
    legacyTpId,
    aliasTpIds,
    eraAliasTpIds,
  }: ImportRosterOptions): Promise<TpRosterImportOutcome> {
    const teamErrors: ImportError[] = [];
    const context = await this.rosterContext.resolve({
      roster,
      era,
      externalSystemName,
      errors: teamErrors,
    });
    if (context === undefined) {
      return this.notImported(teamErrors);
    }
    const teamEras = await this.teamUpsert.upsertTeam({
      roster,
      context,
      errors: teamErrors,
      legacyTpId,
      aliasTpIds,
      eraAliasTpIds,
    });
    if (teamEras === undefined) {
      return this.notImported(teamErrors);
    }
    const team = this.importResults.result({ imported: 1, errors: teamErrors });

    const playerErrors: ImportError[] = [];
    const teamEra = teamEras.find((row) => row.eraId === context.era.id);
    if (teamEra === undefined) {
      playerErrors.push(
        this.importResults.error({
          item: { rosterId: roster.id, era },
          message: `Skipped the players of roster ${roster.id}: could not resolve its team era for era "${era}"`,
        }),
      );
      return {
        team,
        players: this.importResults.result({
          imported: 0,
          errors: playerErrors,
        }),
        teamEras,
        teamEra: undefined,
        importedPlayers: [],
      };
    }

    const lonerMasterIds =
      rawContent === undefined
        ? undefined
        : this.journeymen.lonerMasterIds(rawContent);
    const players = await this.playersImport.importPlayers({
      roster,
      matchEmbeddedPlayers,
      context,
      teamEraId: teamEra.id,
      deferSppTotal,
      lonerMasterIds,
      errors: playerErrors,
    });
    await this.mercenaryRaceEras.sync({
      positionIds: players.mercenaryPositionIds,
      teamRaceCode: roster.teamRaceCode,
      context,
      errors: playerErrors,
    });
    if (rawContent !== undefined) {
      await this.playerSkills.syncPlayerSkills({
        roster,
        content: rawContent,
        importedPlayers: players.importedPlayers,
        increasesByPlayerId: players.increasesByPlayerId,
        confirmNewAdvancements,
        journeymen:
          lonerMasterIds === undefined
            ? undefined
            : { playerIds: players.journeymanPlayerIds, lonerMasterIds },
        context,
        errors: playerErrors,
      });
    }
    return {
      team,
      players: this.importResults.result({
        imported: players.imported,
        errors: playerErrors,
      }),
      teamEras,
      teamEra,
      importedPlayers: players.importedPlayers,
    };
  }

  private notImported(teamErrors: ImportError[]): TpRosterImportOutcome {
    return {
      team: this.importResults.result({ imported: 0, errors: teamErrors }),
      players: this.importResults.result({ imported: 0, errors: [] }),
      teamEras: [],
      teamEra: undefined,
      importedPlayers: [],
    };
  }
}

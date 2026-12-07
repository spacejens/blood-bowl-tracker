import type {
  ImportError,
  ImportResult,
  TeamEra,
  TpMatchEmbeddedPlayer,
} from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import { TpBlockedError } from '@blood-bowl-tracker/scrape-tp';
import { Injectable } from '@nestjs/common';

import { TpRosterImportService } from '../roster/tp-roster-import.service';
import { TpEraResolutionService } from './tp-era-resolution.service';
import { TpFetchNotes } from './tp-fetch-notes';
import type { TpLivePlayerSppFacts } from './tp-player-spp-facts.service';
import { TpPlayerSppFactsService } from './tp-player-spp-facts.service';
import { TpRosterFetchService } from './tp-roster-fetch.service';

/** Options for {@link TpLiveTeamImportService.importTeam}. */
export interface ImportTeamOptions {
  /** TP's roster id for the team, as its roster page URL shows it: a number in older data, a UUID in newer. */
  rosterId: string;
  /**
   * The era to import the team under, by name. Resolved from the team's
   * race's one ongoing era when omitted.
   */
  era?: string;
  /** The name TP's external system is registered under. */
  externalSystemName: string;
  /**
   * The scrape-tp session to fetch through, so a caller importing several
   * teams paces them as one visit. A fresh session is started when omitted.
   */
  session?: TpFetchSession;
  /**
   * The import run's notes, so a roster or match page already fetched in
   * this run is not fetched again. Every page is fetched when omitted.
   */
  notes?: TpFetchNotes;
  /**
   * The team's players seen only in a match's roster snapshot, so a player
   * who has since left the roster is still imported. A live match import
   * passes its match's snapshot; a plain team import passes none.
   */
  matchEmbeddedPlayers?: TpMatchEmbeddedPlayer[];
}

/** What one live team import did. */
export interface TpLiveTeamImportResult {
  /** The team upsert, including any failure before it (fetch, parse, era). */
  team: ImportResult;
  /** The team's players; nothing imported when the team itself was not. */
  players: ImportResult;
  /** The era the team was imported under; undefined when it was not imported. */
  era: string | undefined;
  /**
   * The team era the team was imported into, by its numeric ids (`id` is
   * `team_eras.id`, `eraId` is `eras.id`); undefined when the team, or its
   * team era for that era, was not imported.
   */
  teamEra: TeamEra | undefined;
  /**
   * The SPP facts of every player imported, for the SPP adjustments step a
   * live match or competition import runs once the players' match events
   * are written; empty when the team was not imported. A plain team import
   * settles nothing itself.
   */
  sppPlayers: TpLivePlayerSppFacts[];
}

@Injectable()
export class TpLiveTeamImportService {
  constructor(
    private readonly rosterFetch: TpRosterFetchService,
    private readonly eraResolution: TpEraResolutionService,
    private readonly rosterImport: TpRosterImportService,
    private readonly importResults: ImportResultService,
    private readonly sppFacts: TpPlayerSppFactsService,
    private readonly ids: TpIdShapeService,
  ) {}

  /**
   * Import one team, its players and their skills from TP's live API: fetch
   * and parse its roster, resolve its era, then upsert it through the same
   * server-side roster import `tpRosters.import` uses, straight into the
   * database, passing the raw roster along so the players' skills are synced
   * too. The team needs no competition. A match's embedded roster snapshot,
   * when given, is imported with it. Every failure is reported in the
   * returned results, never thrown; the players are skipped when the team
   * itself was not imported. A TP block (`TpBlockedError`) is the one
   * exception: it is rethrown at once, so no further request is made to a
   * TP that refuses every request. The result carries the imported players'
   * SPP facts; this import does not settle their SPP adjustments (a live
   * match or competition import does, once their match events are written).
   * With the run's `notes`, a roster already fetched in the run is not
   * fetched again; the era resolution and roster import still run. A
   * roster fetched by a numeric id whose own id is a UUID (a match that
   * still names a team by its old id) is imported with that numeric id as
   * its old id, so it lands on the team stored under it.
   */
  async importTeam({
    rosterId,
    era,
    externalSystemName,
    session,
    notes,
    matchEmbeddedPlayers,
  }: ImportTeamOptions): Promise<TpLiveTeamImportResult> {
    try {
      const errors: ImportError[] = [];
      const fetched = await this.rosterFetch.fetchRoster({
        rosterId,
        errors,
        session,
        notes,
      });
      if (fetched === undefined) {
        return this.notImported(errors);
      }
      const { roster, content } = fetched;
      const legacyTpId =
        this.ids.isLegacyNumeric(rosterId) &&
        !this.ids.isLegacyNumeric(roster.id)
          ? rosterId
          : undefined;
      const resolvedEra = await this.eraResolution.resolveEra({
        roster,
        era,
        externalSystemName,
        errors,
      });
      if (resolvedEra === undefined) {
        return this.notImported(errors);
      }

      const { team, players, teamEra, importedPlayers } =
        await this.rosterImport.importRoster({
          roster,
          era: resolvedEra,
          externalSystemName,
          matchEmbeddedPlayers,
          rawContent: content,
          confirmNewAdvancements: true,
          ...(legacyTpId === undefined ? {} : { legacyTpId }),
        });
      return {
        team,
        players,
        era: team.imported > 0 ? resolvedEra : undefined,
        teamEra,
        sppPlayers: this.sppFacts.collect({ roster, importedPlayers }),
      };
    } catch (error) {
      if (error instanceof TpBlockedError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      return this.notImported([
        {
          item: { rosterId },
          message: `Unexpected error importing team ${rosterId}: ${message}`,
        },
      ]);
    }
  }

  private notImported(errors: ImportError[]): TpLiveTeamImportResult {
    return {
      team: this.importResults.result({ imported: 0, errors }),
      players: this.importResults.result({ imported: 0, errors: [] }),
      era: undefined,
      teamEra: undefined,
      sppPlayers: [],
    };
  }
}

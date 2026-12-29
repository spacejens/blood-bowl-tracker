import type {
  ImportError,
  ImportResult,
} from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import type { TpMatch } from '@blood-bowl-tracker/parse-tp';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import { Injectable } from '@nestjs/common';

import type { TpMatchCoreImportResult } from '../match/tp-match-import.service';
import { TpMatchImportService } from '../match/tp-match-import.service';
import type { TpBracket } from './tp-bracket-fetch.service';
import { TpFetchCache } from './tp-fetch-cache';
import type { TpFetchTeamImportResult } from './tp-fetch-team-import.service';
import { TpFetchTeamImportService } from './tp-fetch-team-import.service';
import { TpMatchFetchService } from './tp-match-fetch.service';

/** Options for {@link TpMatchDataImportService.importTeams}. */
export interface ImportMatchTeamsOptions {
  /** TP's match id, as the match page URL shows it: a number in older data, a UUID in newer. */
  matchId: string;
  /** The match's tournament, as named in TP's frontend URLs. */
  tournamentSlug: string;
  /**
   * The era to import the home team under, by name; the away team follows
   * the era the home team was imported under. Resolved from the home team's
   * race's one ongoing era when undefined.
   */
  era: string | undefined;
  /** The scrape-tp session every request is paced through. */
  session: TpFetchSession;
  /**
   * The import run's fetch cache, so a roster or match page already fetched in
   * this run is not fetched again. Every page is fetched when undefined.
   */
  fetchCache: TpFetchCache | undefined;
  /**
   * Accept a match TP records no result for yet, to be written as a planned
   * match. Default off: such a match is refused, so a caller that expects a
   * completed match never stores a planned one by mistake.
   */
  acceptUnplayed?: boolean;
}

/** A fetched match, accepted for import, whose two teams are both imported. */
export interface TpMatchReadyToWrite {
  match: TpMatch;
  /** The era both teams were imported under: the home team's. */
  era: string;
}

/** What {@link TpMatchDataImportService.importTeams} did. */
export interface TpMatchTeamsImport {
  /**
   * The match fetch and its completion check: only ever failures, never
   * counted as imported (the match row is written later, if at all).
   */
  matchFetch: ImportResult;
  homeTeam: TpFetchTeamImportResult;
  awayTeam: TpFetchTeamImportResult;
  /**
   * The match and its teams' era, ready to write; undefined when the fetch,
   * the completion check or either team import failed.
   */
  ready: TpMatchReadyToWrite | undefined;
}

/** Options for {@link TpMatchDataImportService.writeMatch}. */
export interface WriteTpMatchOptions {
  match: TpMatch;
  /** The match's tournament's bracket; its competition must already be imported. */
  bracket: TpBracket;
}

/** Options for {@link TpMatchDataImportService.importMatchData}. */
export interface ImportMatchDataOptions extends ImportMatchTeamsOptions {
  /** The match's tournament's bracket; its competition must already be imported. */
  bracket: TpBracket;
}

/** What importing one match's data did: both teams, then the match's own stages. */
export interface TpMatchDataImportResult extends TpMatchCoreImportResult {
  homeTeam: TpFetchTeamImportResult;
  awayTeam: TpFetchTeamImportResult;
}

/**
 * Imports one already-known TP match's own data live: fetch it by id, refuse
 * it unless completed (or `acceptUnplayed` is set), import both its teams (the
 * away team in the home team's era), then write it through the same
 * server-side core `tpMatches.import` uses, against a competition already
 * imported. The shared primitive below both the single live match import
 * (which upserts the competition between the two phases) and the
 * completed-matches backfill (which already holds the bracket). Idempotent:
 * every write is an upsert. Failures are reported in the results; only an
 * unexpected error (such as a database failure) propagates, for the caller to
 * catch.
 */
@Injectable()
export class TpMatchDataImportService {
  constructor(
    private readonly matchFetch: TpMatchFetchService,
    private readonly teamImport: TpFetchTeamImportService,
    private readonly matchImport: TpMatchImportService,
    private readonly importResults: ImportResultService,
  ) {}

  /**
   * Fetch the match, refuse it unless it has a recorded result or
   * `acceptUnplayed` is set, then import its home team and its away team. A
   * step whose prerequisite failed is not attempted and reports nothing
   * imported.
   */
  async importTeams({
    matchId,
    tournamentSlug,
    era,
    session,
    fetchCache,
    acceptUnplayed = false,
  }: ImportMatchTeamsOptions): Promise<TpMatchTeamsImport> {
    const matchErrors: ImportError[] = [];
    const match = await this.matchFetch.fetchMatch({
      matchId,
      tournamentSlug,
      errors: matchErrors,
      session,
      ...(fetchCache !== undefined && { fetchCache }),
    });
    const refused =
      match !== undefined && match.winner === undefined && !acceptUnplayed;
    if (refused) {
      matchErrors.push(
        this.importResults.error({
          item: { matchId },
          message: `TP match ${matchId} is not completed yet (it has no recorded result); only completed matches are imported.`,
        }),
      );
    }
    const matchFetch = this.importResults.result({
      imported: 0,
      errors: matchErrors,
    });
    if (match === undefined || refused) {
      return {
        matchFetch,
        homeTeam: this.noTeam(),
        awayTeam: this.noTeam(),
        ready: undefined,
      };
    }

    const homeTeam = await this.teamImport.importTeam({
      rosterId: match.homeTeamTpId,
      ...(era !== undefined && { era }),
      session,
      ...(fetchCache !== undefined && { fetchCache }),
      matchEmbeddedPlayers: match.homeRosterPlayers,
    });
    if (homeTeam.era === undefined) {
      return {
        matchFetch,
        homeTeam,
        awayTeam: this.noTeam(),
        ready: undefined,
      };
    }
    const awayTeam = await this.teamImport.importTeam({
      rosterId: match.awayTeamTpId,
      era: homeTeam.era,
      session,
      ...(fetchCache !== undefined && { fetchCache }),
      matchEmbeddedPlayers: match.awayRosterPlayers,
    });
    if (awayTeam.era === undefined) {
      return { matchFetch, homeTeam, awayTeam, ready: undefined };
    }
    return {
      matchFetch,
      homeTeam,
      awayTeam,
      ready: { match, era: homeTeam.era },
    };
  }

  /**
   * Write the match through the shared core, under its bracket's competition.
   * Every live import of a played match goes through here, so this is what
   * marks newly played matches for bot nominations.
   */
  writeMatch({
    match,
    bracket,
  }: WriteTpMatchOptions): Promise<TpMatchCoreImportResult> {
    return this.matchImport.importMatch({
      match,
      bracket: bracket.matches,
      playoffPlaces: bracket.tournament.playoffPlaces,
      stagesUncertain: bracket.stagesUncertain,
      competitionTpId: bracket.tournament.id,
      markForBotNominations: true,
    });
  }

  /**
   * {@link importTeams}, then {@link writeMatch} when both teams were
   * imported. When they were not, the match fetch's result is reported on
   * the match stage and nothing is written.
   */
  async importMatchData({
    bracket,
    ...teamOptions
  }: ImportMatchDataOptions): Promise<TpMatchDataImportResult> {
    const { matchFetch, homeTeam, awayTeam, ready } =
      await this.importTeams(teamOptions);
    if (ready === undefined) {
      return {
        homeTeam,
        awayTeam,
        match: matchFetch,
        participation: this.nothing(),
        starPlayerHires: this.nothing(),
        hiredStarPlayers: [],
        events: this.nothing(),
        outcome: this.nothing(),
      };
    }
    const core = await this.writeMatch({
      match: ready.match,
      bracket,
    });
    return { homeTeam, awayTeam, ...core };
  }

  private nothing(): ImportResult {
    return this.importResults.result({ imported: 0, errors: [] });
  }

  private noTeam(): TpFetchTeamImportResult {
    return {
      team: this.nothing(),
      players: this.nothing(),
      era: undefined,
      teamEra: undefined,
      sppPlayers: [],
    };
  }
}

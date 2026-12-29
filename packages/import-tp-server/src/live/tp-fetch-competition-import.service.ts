import type {
  ImportError,
  ImportResult,
  TpCompetitionImportResult,
} from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import {
  TpBlockedError,
  TpFetcherService,
} from '@blood-bowl-tracker/scrape-tp';
import { Injectable } from '@nestjs/common';

import { TpCompetitionImportService } from '../competition/tp-competition-import.service';
import { TpCompetitionSlugLookupService } from '../competition/tp-competition-slug-lookup.service';
import { TpAwardsFetchService } from './tp-awards-fetch.service';
import { TpBracketFetchService } from './tp-bracket-fetch.service';
import { TpCompetitionMatchesBackfillService } from './tp-competition-matches-backfill.service';
import type { TpFetchCompetitionTeamResult } from './tp-competition-participants-backfill.service';
import { TpCompetitionParticipantsBackfillService } from './tp-competition-participants-backfill.service';
import { TpExtraTrophyAwardsService } from './tp-extra-trophy-awards.service';
import { TpFetchCache } from './tp-fetch-cache';
import type { TpImportProgressListener } from './tp-import-progress';
import {
  type CompletedMatchIdsOptions,
  TpPlannedMatchesImportService,
  type TpPlannedMatchesResult,
} from './tp-planned-matches-import.service';
import { TpSppAdjustmentsService } from './tp-spp-adjustments.service';

export type { TpFetchCompetitionTeamResult } from './tp-competition-participants-backfill.service';

/** Options for {@link TpFetchCompetitionImportService.importCompetition}. */
export interface ImportFetchCompetitionOptions {
  /** The tournament, as named in TP's frontend URLs. */
  tournamentSlug: string;
  /**
   * The era to import the competition and its teams under, by name. When
   * omitted, each registered team resolves its own era, and the competition
   * is imported under the one era they agree on (see `importCompetition`).
   */
  era?: string;
  /**
   * The scrape-tp session to fetch through, so every request of the import
   * is paced as one visit. A fresh session is started when omitted.
   */
  session?: TpFetchSession;
  /**
   * Backfill every completed match of the competition even when it was
   * already imported. A competition this import newly creates always has
   * its completed matches backfilled; this forces it for one that exists,
   * which otherwise only has its stored planned matches completed.
   */
  forceMatchBackfill?: boolean;
  /**
   * Told how far the import has got: the registered teams (stage `teams`),
   * then, when the match backfill runs, its matches (stage `matches`).
   */
  onProgress?: TpImportProgressListener;
  /**
   * Import only a competition never imported before. The competition's slug
   * is looked up first (a TP external id of every TP-imported competition);
   * when found, nothing is fetched or imported and the result is `skipped:
   * 'already-imported'`. When it is new but the import can only stop because
   * TP lists no registered teams yet to resolve its era from, the result is
   * `skipped: 'deferred'`: a later call can import it once teams register.
   */
  onlyIfNew?: boolean;
}

/**
 * Why an `onlyIfNew` import did nothing: the competition was already
 * imported, or it is new but has no registered teams yet, so its era cannot
 * be resolved and the import is left for a later call. Neither is a failure.
 */
export type TpFetchCompetitionImportSkip = 'already-imported' | 'deferred';

/**
 * What one live competition import did, one result per stage: the
 * `tpCompetitions.import` stages (`competition` also covers the bracket
 * fetch, `participation` the inscriptions fetch and `trophyAwards` the
 * awards fetch), plus the live-only stages below.
 */
export interface TpFetchCompetitionImportResult extends TpCompetitionImportResult {
  /** One live team import per registered team, in inscription order. */
  teams: TpFetchCompetitionTeamResult[];
  /**
   * Awarding the trophies TP does not record itself (see
   * TpExtraTrophyAwardsService), run only once the competition is finished:
   * its awards fetch returned at least one award. Nothing imported otherwise,
   * and one error when skipped because matches may be missing: the import's
   * own match backfill blocked the awards, or the planned matches since
   * played could not be looked up.
   */
  extraTrophyAwards: ImportResult;
  /**
   * Settling the SPP total and adjustment of every registered team's
   * players, last, once the competition is imported (after its match
   * backfill, when that ran). Nothing imported otherwise; a failure here
   * never fails the import.
   */
  sppAdjustments: ImportResult;
  /**
   * The era the competition was imported under: the given one, or the one
   * its teams agreed on. Undefined when the import stopped before an era was
   * settled.
   */
  era: string | undefined;
  /**
   * Storing the competition's matches not played yet, counted apart from
   * the completed ones, and removing the stored ones TP no longer lists
   * (`removed`), plus one error when the stored ones since played could not
   * be looked up. Present whenever the competition was imported.
   */
  plannedMatches?: TpPlannedMatchesResult;
  /**
   * Importing completed matches of the competition's bracket: every one when
   * the competition was newly created or `forceMatchBackfill` was set, else
   * those stored as planned that TP now shows as played. Present only when
   * there was something to import that way.
   */
  matchesBackfill?: ImportResult;
  /**
   * Database ids of the matches the bot should nominate players from: newly
   * recorded as played by a live import, not dealt with yet, and imported with
   * all their events. Left out when there are none.
   */
  matchIdsToNominateFrom?: number[];
  /** Set only when an `onlyIfNew` import did nothing on purpose (see TpFetchCompetitionImportSkip). */
  skipped?: TpFetchCompetitionImportSkip;
}

@Injectable()
export class TpFetchCompetitionImportService {
  constructor(
    private readonly fetcher: TpFetcherService,
    private readonly bracketFetch: TpBracketFetchService,
    private readonly awardsFetch: TpAwardsFetchService,
    private readonly participantsBackfill: TpCompetitionParticipantsBackfillService,
    private readonly competitionImport: TpCompetitionImportService,
    private readonly matchesBackfill: TpCompetitionMatchesBackfillService,
    private readonly extraTrophyAwards: TpExtraTrophyAwardsService,
    private readonly importResults: ImportResultService,
    private readonly sppAdjustmentsSync: TpSppAdjustmentsService,
    private readonly slugLookup: TpCompetitionSlugLookupService,
    private readonly plannedMatches: TpPlannedMatchesImportService,
  ) {}

  /**
   * Import one competition from TP's live API: fetch its bracket, registered
   * teams and awards, then import them through the shared core
   * `tpCompetitions.import` also uses. See
   * docs/import-tp-server/competition-import.md for the stage order. Stages
   * with non-obvious conditions: registered teams are always imported live,
   * keeping rosters current; matches not played yet are stored from the fixture
   * lists on every import, and stored ones those lists no longer show are
   * removed; the match backfill covers every completed match only when the
   * competition was newly created or `forceMatchBackfill` is set, and otherwise
   * just the stored planned matches TP now shows as played; extra trophy awards
   * need a finished competition and are skipped with one error when matches may
   * be missing (the backfill blocked the awards, or the stored planned matches
   * could not be looked up), since a missing match would skew them for good;
   * SPP settlement follows the backfill because it re-imports rosters.
   *
   * Failures are reported in the returned results, never thrown. The one
   * exception is `TpBlockedError`, rethrown at once so no further request is
   * made against a TP that refuses them; one met during the backfill has
   * `backfillInterrupted` set first, so a retry knows to force the backfill.
   * A failed inscriptions fetch fails the competition stage unless `era` is
   * given. A failed awards or inscriptions fetch leaves the stored end date
   * as is, since the finished state is then unknown.
   *
   * With `onlyIfNew`, an already imported competition returns
   * `skipped: 'already-imported'` before any TP request. A new competition
   * whose inscriptions listed no registered teams, so no era resolves,
   * returns its usual no-era result plus `skipped: 'deferred'`.
   *
   * Each call keeps its own fetch cache (`TpFetchCache`) for its whole run,
   * so a roster or match page is fetched from TP once per run even though
   * the match backfill re-imports every team per match; the cache is
   * dropped when the call ends.
   */
  async importCompetition({
    tournamentSlug,
    era,
    session,
    forceMatchBackfill = false,
    onProgress,
    onlyIfNew = false,
  }: ImportFetchCompetitionOptions): Promise<TpFetchCompetitionImportResult> {
    const teams: TpFetchCompetitionTeamResult[] = [];
    let backfilling = false;
    // Kept outside the try, so an unexpected error in a later step still
    // returns the matches already complete.
    let toNominateFrom: number[] = [];
    try {
      if (
        onlyIfNew &&
        (await this.slugLookup.isImportedWithTeams({
          tournamentSlug,
        }))
      ) {
        return { ...this.nothingImported(), skipped: 'already-imported' };
      }
      const visit = session ?? this.fetcher.createSession();
      const fetchCache = new TpFetchCache();
      const competitionErrors: ImportError[] = [];
      const bracket = await this.bracketFetch.fetchBracket({
        tournamentSlug,
        errors: competitionErrors,
        session: visit,
      });
      if (bracket === undefined) {
        return {
          ...this.nothingImported(),
          competition: this.failed(competitionErrors),
        };
      }

      const registered = await this.participantsBackfill.importRegisteredTeams({
        tournamentSlug,
        categoryIds: bracket.tournament.categoryIds,
        ...(era !== undefined && { era }),
        session: visit,
        fetchCache,
        ...(onProgress !== undefined && { onProgress }),
      });
      teams.push(...registered.teams);
      const participationErrors = registered.errors;
      const participantRosterIds = registered.rosterIds;

      const competitionEra =
        era ??
        this.agreedEra({ tournamentSlug, teams, errors: competitionErrors });
      if (competitionEra === undefined) {
        // Only "no registered teams at all" defers: TP has not opened the
        // competition's teams yet. Disagreeing eras or a failed inscriptions
        // fetch stay real failures.
        const deferred = onlyIfNew && registered.rosterIds?.length === 0;
        return {
          ...this.nothingImported(),
          competition: this.failed(competitionErrors),
          teams,
          participation: this.importResults.result({
            imported: 0,
            errors: participationErrors,
          }),
          ...(deferred ? { skipped: 'deferred' as const } : {}),
        };
      }

      const trophyErrors: ImportError[] = [];
      const awards =
        participantRosterIds === undefined
          ? undefined
          : await this.awardsFetch.fetchAwards({
              tournamentSlug,
              errors: trophyErrors,
              session: visit,
              ...(registered.inscriptionTeams !== undefined && {
                inscriptionTeams: registered.inscriptionTeams,
              }),
            });

      const core = await this.competitionImport.importCompetition({
        tournament: {
          id: bracket.tournament.id,
          name: bracket.tournament.name,
          slug: tournamentSlug,
          playoffPlaces: bracket.tournament.playoffPlaces,
        },
        playedDates: bracket.playedDates,
        era: competitionEra,
        participantRosterIds: participantRosterIds ?? [],
        awards,
      });
      const imported: TpFetchCompetitionImportResult = {
        competition: this.withErrors({
          result: core.competition,
          errors: competitionErrors,
        }),
        teams,
        participation: this.withErrors({
          result: core.participation,
          errors: participationErrors,
        }),
        trophyAwards: this.withErrors({
          result: core.trophyAwards,
          errors: trophyErrors,
        }),
        extraTrophyAwards: this.importResults.result({
          imported: 0,
          errors: [],
        }),
        sppAdjustments: this.importResults.result({ imported: 0, errors: [] }),
        era: competitionEra,
      };
      const competitionImported = core.competition.imported > 0;
      const plannedMatches =
        competitionImported && core.competitionId !== undefined
          ? await this.plannedMatches.syncPlannedMatches({
              bracket,
              competitionId: core.competitionId,
              tournamentSlug,
            })
          : undefined;
      backfilling =
        competitionImported && (core.competitionCreated || forceMatchBackfill);
      // Completing planned matches is not a backfill a retry must force: a
      // match TP blocks is still stored as planned, so any later import finds
      // it. The matches completed before the block are not found again, so any
      // that await bot nominations keep waiting until they are imported live
      // again themselves or a backfill is forced.
      const completed =
        backfilling || core.competitionId === undefined
          ? undefined
          : await this.completedPlannedMatches({
              bracket,
              competitionId: core.competitionId,
              tournamentSlug,
            });
      const onlyMatchIds = completed?.ids;
      const lookupError = completed?.error;
      const backfilledMatches =
        backfilling || (onlyMatchIds !== undefined && onlyMatchIds.size > 0)
          ? await this.matchesBackfill.backfill({
              tournamentSlug,
              era: competitionEra,
              session: visit,
              bracket,
              fetchCache,
              ...(onlyMatchIds !== undefined && { onlyMatchIds }),
              ...(onProgress !== undefined && { onProgress }),
            })
          : undefined;
      const matchesBackfill = backfilledMatches?.result;
      toNominateFrom = backfilledMatches?.matchIdsToNominateFrom ?? [];
      const finished = awards !== undefined && awards.length > 0;
      const extraTrophyAwards =
        finished && core.competitionId !== undefined
          ? await this.extras({
              competitionId: core.competitionId,
              tournamentSlug,
              matchesMayBeMissing:
                lookupError !== undefined ||
                backfilledMatches?.awardsBlocked === true,
            })
          : imported.extraTrophyAwards;
      const sppAdjustments =
        core.competition.imported > 0
          ? await this.sppAdjustmentsSync.settle(
              [
                ...teams.flatMap((team) => team.sppPlayers),
                ...(backfilledMatches?.sppPlayers ?? []),
              ],
              {
                excludePlayerIds: backfilledMatches?.eventFailedPlayerIds ?? [],
              },
            )
          : imported.sppAdjustments;
      return {
        ...imported,
        extraTrophyAwards,
        sppAdjustments,
        ...(plannedMatches === undefined
          ? {}
          : {
              plannedMatches:
                lookupError === undefined
                  ? plannedMatches
                  : {
                      ...this.importResults.result({
                        imported: plannedMatches.imported,
                        errors: [...plannedMatches.errors, lookupError],
                      }),
                      removed: plannedMatches.removed,
                    },
            }),
        ...(matchesBackfill === undefined ? {} : { matchesBackfill }),
        ...(toNominateFrom.length > 0 && {
          matchIdsToNominateFrom: toNominateFrom,
        }),
      };
    } catch (error) {
      if (error instanceof TpBlockedError) {
        if (backfilling) {
          error.backfillInterrupted = true;
        }
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      return {
        ...this.nothingImported(),
        teams,
        competition: this.failed([
          {
            item: { tournamentSlug },
            message: `Unexpected error importing competition ${tournamentSlug}: ${message}`,
          },
        ]),
        ...(toNominateFrom.length > 0 && {
          matchIdsToNominateFrom: toNominateFrom,
        }),
      };
    }
  }

  /**
   * The stored planned matches TP now shows as played. A failed lookup gives
   * none, plus the error to report, so the rest of the import carries on. A
   * TP block is rethrown.
   */
  private async completedPlannedMatches({
    tournamentSlug,
    ...options
  }: CompletedMatchIdsOptions & { tournamentSlug: string }): Promise<{
    ids: Set<string>;
    error?: ImportError;
  }> {
    try {
      return { ids: await this.plannedMatches.completedMatchIds(options) };
    } catch (error) {
      if (error instanceof TpBlockedError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      return {
        ids: new Set(),
        error: this.importResults.error({
          item: { tournamentSlug },
          message: `Unexpected error finding the planned matches since played of competition ${tournamentSlug}: ${message}`,
        }),
      };
    }
  }

  /**
   * The extra trophy awards, unless matches may be missing: an award computed
   * from incomplete matches is never corrected later (trophies already
   * awarded are skipped). The skip is recorded as one error. Without a
   * backfill in this import, the extras rely on the matches imported earlier.
   */
  private async extras({
    competitionId,
    tournamentSlug,
    matchesMayBeMissing,
  }: {
    competitionId: number;
    tournamentSlug: string;
    matchesMayBeMissing: boolean;
  }): Promise<ImportResult> {
    if (matchesMayBeMissing) {
      return this.extraTrophyAwards.skippedForMissingMatches(tournamentSlug);
    }
    return this.extraTrophyAwards.computeExtras({
      competitionId,
      tournamentSlug,
    });
  }

  /** A core stage's result, with the live fetch's own errors ahead of it. */
  private withErrors({
    result,
    errors,
  }: {
    result: ImportResult;
    errors: ImportError[];
  }): ImportResult {
    return this.importResults.result({
      imported: result.imported,
      errors: [...errors, ...result.errors],
    });
  }

  private failed(errors: ImportError[]): ImportResult {
    return this.importResults.result({ imported: 0, errors });
  }

  /** Every stage reporting nothing imported and no error. */
  private nothingImported(): TpFetchCompetitionImportResult {
    const nothing = () =>
      this.importResults.result({ imported: 0, errors: [] });
    return {
      competition: nothing(),
      teams: [],
      participation: nothing(),
      trophyAwards: nothing(),
      extraTrophyAwards: nothing(),
      sppAdjustments: nothing(),
      era: undefined,
    };
  }

  /**
   * The one era every registered team that resolved an era was imported
   * under. Undefined, with the reason pushed onto `errors`, when they
   * disagree or none resolved one — a competition only ever registers teams
   * of one era, so either means its era cannot be determined yet.
   */
  private agreedEra({
    tournamentSlug,
    teams,
    errors,
  }: {
    tournamentSlug: string;
    teams: TpFetchCompetitionTeamResult[];
    errors: ImportError[];
  }): string | undefined {
    const eras = [
      ...new Set(
        teams.flatMap((team) => (team.era === undefined ? [] : [team.era])),
      ),
    ];
    if (eras.length === 1) {
      return eras[0];
    }
    const reason =
      teams.length === 0
        ? 'no registered teams were found to resolve an era from'
        : eras.length === 0
          ? 'none of its registered teams was imported under an era'
          : `its registered teams were imported under different eras (${eras.join(', ')})`;
    errors.push(
      this.importResults.error({
        item: { tournamentSlug },
        message: `Could not resolve an era for competition ${tournamentSlug}: ${reason}. Pass an era explicitly.`,
      }),
    );
    return undefined;
  }
}

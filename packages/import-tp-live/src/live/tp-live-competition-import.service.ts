import type {
  ImportError,
  ImportResult,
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
import type { TpLiveCompetitionTeamResult } from './tp-competition-participants-backfill.service';
import { TpCompetitionParticipantsBackfillService } from './tp-competition-participants-backfill.service';
import { TpExtraTrophyAwardsService } from './tp-extra-trophy-awards.service';
import { TpFetchNotes } from './tp-fetch-notes';
import type { TpImportProgressListener } from './tp-import-progress';
import { TpLiveSppAdjustmentsService } from './tp-live-spp-adjustments.service';

export type { TpLiveCompetitionTeamResult } from './tp-competition-participants-backfill.service';

/** Options for {@link TpLiveCompetitionImportService.importCompetition}. */
export interface ImportLiveCompetitionOptions {
  /** The tournament, as named in TP's frontend URLs. */
  tournamentSlug: string;
  /**
   * The era to import the competition and its teams under, by name. When
   * omitted, each registered team resolves its own era, and the competition
   * is imported under the one era they agree on (see `importCompetition`).
   */
  era?: string;
  /** The name TP's external system is registered under. */
  externalSystemName: string;
  /**
   * The scrape-tp session to fetch through, so every request of the import
   * is paced as one visit. A fresh session is started when omitted.
   */
  session?: TpFetchSession;
  /**
   * Backfill every completed match of the competition even when it was
   * already imported. A competition this import newly creates always has
   * its completed matches backfilled; this forces it for one that exists.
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
export type TpLiveCompetitionImportSkip = 'already-imported' | 'deferred';

/** What one live competition import did, one result per stage. */
export interface TpLiveCompetitionImportResult {
  /** The bracket fetch and the competition upsert. */
  competition: ImportResult;
  /** One live team import per registered team, in inscription order. */
  teams: TpLiveCompetitionTeamResult[];
  /** The inscriptions fetch and linking the registered teams. */
  participation: ImportResult;
  /** The awards fetch and recording the trophy awards. */
  trophyAwards: ImportResult;
  /**
   * Awarding the trophies TP does not record itself (see
   * TpExtraTrophyAwardsService), run only once the competition is finished:
   * its awards fetch returned at least one award. Nothing imported otherwise,
   * and one error when the import's own match backfill reported errors.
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
   * Importing every completed match of the competition's bracket. Present
   * only when that backfill ran: the competition was newly created, or
   * `forceMatchBackfill` was set, and the competition itself was imported.
   */
  matchesBackfill?: ImportResult;
  /** Set only when an `onlyIfNew` import did nothing on purpose (see TpLiveCompetitionImportSkip). */
  skipped?: TpLiveCompetitionImportSkip;
}

@Injectable()
export class TpLiveCompetitionImportService {
  constructor(
    private readonly fetcher: TpFetcherService,
    private readonly bracketFetch: TpBracketFetchService,
    private readonly awardsFetch: TpAwardsFetchService,
    private readonly participantsBackfill: TpCompetitionParticipantsBackfillService,
    private readonly competitionImport: TpCompetitionImportService,
    private readonly matchesBackfill: TpCompetitionMatchesBackfillService,
    private readonly extraTrophyAwards: TpExtraTrophyAwardsService,
    private readonly importResults: ImportResultService,
    private readonly sppAdjustmentsSync: TpLiveSppAdjustmentsService,
    private readonly slugLookup: TpCompetitionSlugLookupService,
  ) {}

  /**
   * Import one competition from TP's live API. The steps are: fetch its
   * whole bracket (for the competition's name and dates), fetch every
   * category's inscriptions, and import each registered team live, always
   * (keeping rosters current). Then fetch its awards and import everything
   * through the same server-side core `tpCompetitions.import` uses. A failed
   * awards fetch still imports the competition, with no awards. A failed
   * inscriptions fetch still imports the competition, with no teams, only
   * when `era` is given explicitly; without one, it leaves no teams to
   * resolve an era from, so the competition stage fails instead. Either
   * fetch failure is reported in its own stage. With no era given, the
   * competition is imported under the one era its registered teams were
   * imported under; teams that disagree, or none resolving one, fail the
   * competition stage, while the teams stay imported. Every failure is
   * reported in the returned results, never thrown. A TP block
   * (`TpBlockedError`) is the one exception: it is rethrown at once, so no
   * further team or match is attempted against a TP that refuses every
   * request; a block met during the match backfill has its
   * `backfillInterrupted` set first, so a retry knows to force the backfill
   * of a competition that now exists. Once the competition is imported,
   * every completed match of its bracket is backfilled — reusing the
   * bracket already fetched — when the competition was newly created or
   * `forceMatchBackfill` is set; the backfill reports its own failures in
   * `matchesBackfill` and never fails the import. Last, once
   * the competition is imported and finished (TP returned at least one
   * award), the trophies TP does not record itself are awarded, after the
   * match backfill. They are skipped, with one error, when that backfill
   * reported errors, since a missing match would skew them for good; when no
   * backfill ran they rely on the matches imported earlier. That stage
   * reports its own failures in `extraTrophyAwards` and never fails the
   * import. Last of all, once the competition is imported, every registered
   * team's players, and every player the match backfill imported, have their
   * SPP total and adjustment settled through `TpLiveSppAdjustmentsService`,
   * after the match backfill (the backfill re-imports their rosters),
   * reported in `sppAdjustments`. A failed awards or inscriptions fetch
   * leaves the competition's finished state unknown, so its stored end date
   * is left as stored.
   *
   * With `onlyIfNew`, the competition's slug is looked up first and an
   * already imported competition returns `skipped: 'already-imported'`
   * before any TP request. A new competition whose inscriptions fetch
   * succeeded but listed no registered teams, so no era can be resolved,
   * returns its usual no-era result plus `skipped: 'deferred'`; disagreeing
   * eras, teams resolving no era and a failed inscriptions fetch stay
   * failures.
   *
   * Each call keeps its own fetch notes (`TpFetchNotes`) for its whole run,
   * so a roster or match page is fetched from TP once per run even though
   * the match backfill re-imports every team per match; the notes are
   * dropped when the call ends.
   */
  async importCompetition({
    tournamentSlug,
    era,
    externalSystemName,
    session,
    forceMatchBackfill = false,
    onProgress,
    onlyIfNew = false,
  }: ImportLiveCompetitionOptions): Promise<TpLiveCompetitionImportResult> {
    const teams: TpLiveCompetitionTeamResult[] = [];
    let backfilling = false;
    try {
      if (
        onlyIfNew &&
        (await this.slugLookup.isImportedWithTeams({
          tournamentSlug,
          externalSystemName,
        }))
      ) {
        return { ...this.nothingImported(), skipped: 'already-imported' };
      }
      const visit = session ?? this.fetcher.createSession();
      const notes = new TpFetchNotes();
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
        era,
        externalSystemName,
        session: visit,
        notes,
        onProgress,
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
              inscriptionTeams: registered.inscriptionTeams,
            });

      const core = await this.competitionImport.importCompetition({
        tournament: {
          id: bracket.tournament.id,
          name: bracket.tournament.name,
          slug: tournamentSlug,
        },
        playedDates: bracket.playedDates,
        era: competitionEra,
        participantRosterIds: participantRosterIds ?? [],
        awards,
        externalSystemName,
      });
      const imported: TpLiveCompetitionImportResult = {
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
      backfilling =
        core.competition.imported > 0 &&
        (core.competitionCreated || forceMatchBackfill);
      const backfilledMatches = backfilling
        ? await this.matchesBackfill.backfill({
            tournamentSlug,
            era: competitionEra,
            externalSystemName,
            session: visit,
            bracket,
            notes,
            onProgress,
          })
        : undefined;
      const matchesBackfill = backfilledMatches?.result;
      const finished = awards !== undefined && awards.length > 0;
      const extraTrophyAwards =
        finished && core.competitionId !== undefined
          ? await this.extras({
              competitionId: core.competitionId,
              tournamentSlug,
              matchesBackfill,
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
        ...(matchesBackfill === undefined ? {} : { matchesBackfill }),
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
      };
    }
  }

  /**
   * The extra trophy awards, unless the match backfill run in this import
   * reported errors: some matches may then be missing, and an award computed
   * from incomplete matches is never corrected later (trophies already
   * awarded are skipped). The skip is recorded as one error. Without a
   * backfill in this import, the extras rely on the matches imported earlier.
   */
  private async extras({
    competitionId,
    tournamentSlug,
    matchesBackfill,
  }: {
    competitionId: number;
    tournamentSlug: string;
    matchesBackfill: ImportResult | undefined;
  }): Promise<ImportResult> {
    if (matchesBackfill !== undefined && matchesBackfill.errors.length > 0) {
      return this.extraTrophyAwards.skippedForBackfillErrors(tournamentSlug);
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
  private nothingImported(): TpLiveCompetitionImportResult {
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
    teams: TpLiveCompetitionTeamResult[];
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

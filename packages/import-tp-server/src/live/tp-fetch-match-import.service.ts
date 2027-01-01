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

import type { UpsertedTpCompetition } from '../competition/tp-competition-upsert.service';
import { TpCompetitionUpsertService } from '../competition/tp-competition-upsert.service';
import type { TpBracket } from './tp-bracket-fetch.service';
import { TpBracketFetchService } from './tp-bracket-fetch.service';
import { TpCompetitionMatchesBackfillService } from './tp-competition-matches-backfill.service';
import type { TpParticipantsBackfillResult } from './tp-competition-participants-backfill.service';
import { TpCompetitionParticipantsBackfillService } from './tp-competition-participants-backfill.service';
import { TpExtraTrophyAwardsService } from './tp-extra-trophy-awards.service';
import { TpFetchCache } from './tp-fetch-cache';
import type { TpFetchTeamImportResult } from './tp-fetch-team-import.service';
import type { TpImportProgressListener } from './tp-import-progress';
import type { TpMatchDataImportResult } from './tp-match-data-import.service';
import { TpMatchDataImportService } from './tp-match-data-import.service';
import { TpMatchEventsImportedService } from './tp-match-events-imported.service';
import { TpPlannedMatchesImportService } from './tp-planned-matches-import.service';
import type { TpPlayerSppFacts } from './tp-player-spp-facts.service';
import { TpSppAdjustmentsService } from './tp-spp-adjustments.service';

/** Options for {@link TpFetchMatchImportService.importMatch}. */
export interface ImportFetchMatchOptions {
  /** TP's match id, as the match page URL shows it: a number in older data, a UUID in newer. */
  matchId: string;
  /** The match's tournament, as named in TP's frontend URLs. */
  tournamentSlug: string;
  /**
   * The era to import the home team under, by name; the away team and the
   * competition follow the era the home team was imported under. Resolved
   * from the home team's race's one ongoing era when omitted.
   */
  era?: string;
  /**
   * The scrape-tp session to fetch through, so every request of the import
   * is paced as one visit. A fresh session is started when omitted.
   */
  session?: TpFetchSession;
  /**
   * Backfill the competition's registered teams and every completed match
   * even when the competition was already imported. A competition this
   * import newly creates always has them backfilled; this forces it for one
   * that exists, such as one whose earlier backfill a TP block interrupted.
   */
  forceMatchBackfill?: boolean;
  /**
   * Accept a match TP records no result for yet: its teams and competition
   * are imported and it is stored as a planned match, completed later under
   * the same TP match id. Default off: such a match is refused.
   */
  acceptUnplayed?: boolean;
  /**
   * Told how far the competition's backfill has got, when it runs: its
   * registered teams (stage `teams`), then its matches (stage `matches`).
   */
  onProgress?: TpImportProgressListener;
}

/** Options for {@link TpFetchMatchImportService.finishCompetition}. */
interface FinishCompetitionOptions {
  tournamentSlug: string;
  bracket: TpBracket;
  era: string;
  competition: UpsertedTpCompetition;
  /**
   * Whether the import's match backfill reported errors that block the
   * awards (star player hire errors do not).
   */
  matchesBackfillFailed: boolean;
}

/**
 * What one live match import did, one result per stage: the match-data
 * stages (both teams, then the match row, participation, the star players
 * either team hired, events and outcome — nothing imported for a stage the
 * shared core did not reach), without the hired star players list and the id
 * of a match awaiting nominations, which only the core's callers read.
 * `competition` is the tournament's bracket fetch and competition upsert.
 */
export interface TpFetchMatchImportResult extends Omit<
  TpMatchDataImportResult,
  'hiredStarPlayers' | 'awaitingNominationsMatchId'
> {
  /** The tournament's bracket fetch and competition upsert. */
  competition: ImportResult;
  /**
   * Importing the competition's registered teams, linking them and
   * recording its awards. Present only when the backfill ran: this import
   * created the competition, or `forceMatchBackfill` was set.
   */
  participantsBackfill?: TpParticipantsBackfillResult;
  /**
   * Storing the competition's matches not played yet, once its registered
   * teams are imported. Present only when the backfill ran.
   */
  plannedMatches?: ImportResult;
  /**
   * Importing every completed match of the competition's bracket, this
   * match included again. Present only when the backfill ran.
   */
  matchesBackfill?: ImportResult;
  /**
   * Finishing the competition this import backfilled, once its backfill
   * fetched won awards: re-upserting it as finished (settling its end date)
   * and awarding the trophies TP does not record itself, unless the match
   * backfill blocked the awards (one error is recorded instead). Present only
   * when the backfill ran; nothing imported when no award has been won yet
   * or its awards could not be fetched.
   */
  extraTrophyAwards?: ImportResult;
  /**
   * Settling the SPP total and adjustment of the players whose match events
   * this import wrote: both teams' once the match row is written, and, when
   * the backfill ran, every player it imported, after both backfills.
   * Nothing imported when the match was not written or is not played yet,
   * unless the backfill ran; a failure here never fails the import.
   */
  sppAdjustments: ImportResult;
  /**
   * Database ids of the matches the bot should nominate players from: newly
   * recorded as played by a live import, not dealt with yet, and imported with
   * all their events. Left out when there are none.
   */
  matchIdsToNominateFrom?: number[];
}

@Injectable()
export class TpFetchMatchImportService {
  constructor(
    private readonly fetcher: TpFetcherService,
    private readonly bracketFetch: TpBracketFetchService,
    private readonly competitionUpsert: TpCompetitionUpsertService,
    private readonly matchData: TpMatchDataImportService,
    private readonly participantsBackfill: TpCompetitionParticipantsBackfillService,
    private readonly matchesBackfill: TpCompetitionMatchesBackfillService,
    private readonly importResults: ImportResultService,
    private readonly extraTrophyAwards: TpExtraTrophyAwardsService,
    private readonly sppAdjustmentsSync: TpSppAdjustmentsService,
    private readonly eventsImported: TpMatchEventsImportedService,
    private readonly plannedMatches: TpPlannedMatchesImportService,
  ) {}

  /**
   * Import one match from TP's live API, a completed one unless
   * `acceptUnplayed` is set: fetch it, import both its teams live (always,
   * keeping their rosters current; the away team in the era the home team was
   * imported under), fetch its tournament's whole bracket and upsert the
   * competition, then import the match through the same server-side
   * core `tpMatches.import` uses (which also imports the star players either
   * team hired). When this import creates the competition (or
   * `forceMatchBackfill` is set), it then backfills the competition's
   * registered teams (with their participation links and its trophy awards),
   * stores its matches not played yet, and imports every completed match of the
   * bracket, the requested match included again (harmless: every write is an
   * upsert); otherwise only the requested match is imported, its bracket
   * siblings used for classification and the competition's dates only.
   *
   * An accepted unplayed match is stored as a planned match, with no events
   * and no SPP settled for it unless the backfill runs. One whose playoff
   * stage cannot be told is not stored, which is an error in `match`.
   *
   * The backfills report their own failures and never fail this import. Every
   * failure is reported in the returned results, never thrown; a stage whose
   * prerequisite failed is not attempted and reports nothing imported. A TP
   * block (`TpBlockedError`) is the one exception: it is rethrown at once, so
   * no further team or match is attempted against a TP that refuses every
   * request. A block met during the competition's backfill has its
   * `backfillInterrupted` set first, so a retry knows to force the backfill of
   * a competition that now exists. The competition is created unfinished, with
   * no end date. When the participants backfill fetched won awards, the
   * competition is finished after both backfills: re-upserted as finished,
   * which settles its end date, and awarded the trophies TP does not record,
   * reported in `extraTrophyAwards` (skipped, with one error, when the match
   * backfill blocked the awards). A failed awards fetch leaves the finished
   * state unknown, so neither happens. Last, once the match row is written (and
   * after the backfill, when it ran), the SPP total and adjustment of the
   * players whose events it wrote are settled through
   * `TpSppAdjustmentsService`, reported in `sppAdjustments`; after a backfill
   * that covers every player it imported, including those seen only in the
   * backfilled matches' snapshots.
   *
   * Each call keeps its own fetch cache (`TpFetchCache`) for its whole run,
   * so the backfill fetches neither the requested match (once it has a
   * recorded result) nor a roster already fetched in this run again; the
   * cache is dropped when the call ends.
   */
  async importMatch({
    matchId,
    tournamentSlug,
    era,
    session,
    forceMatchBackfill = false,
    acceptUnplayed,
    onProgress,
  }: ImportFetchMatchOptions): Promise<TpFetchMatchImportResult> {
    let backfilling = false;
    // Kept outside the try, so an unexpected error in a later step still
    // returns the matches already complete.
    let toNominateFrom: number[] = [];
    try {
      const visit = session ?? this.fetcher.createSession();
      const fetchCache = new TpFetchCache();
      const { matchFetch, homeTeam, awayTeam, ready } =
        await this.matchData.importTeams({
          matchId,
          tournamentSlug,
          era,
          session: visit,
          fetchCache,
          ...(acceptUnplayed !== undefined && { acceptUnplayed }),
        });
      if (ready === undefined) {
        return {
          ...this.nothingImported(),
          match: matchFetch,
          homeTeam,
          awayTeam,
        };
      }

      const competitionErrors: ImportError[] = [];
      const bracket = await this.bracketFetch.fetchBracket({
        tournamentSlug,
        errors: competitionErrors,
        session: visit,
      });
      const upserted =
        bracket === undefined
          ? undefined
          : await this.competitionUpsert.upsertCompetition({
              tournament: {
                id: bracket.tournament.id,
                name: bracket.tournament.name,
                slug: tournamentSlug,
                playoffPlaces: bracket.tournament.playoffPlaces,
              },
              playedDates: bracket.playedDates,
              era: ready.era,
              errors: competitionErrors,
            });
      const competition = this.importResults.result({
        imported: upserted === undefined ? 0 : 1,
        errors: competitionErrors,
      });
      if (bracket === undefined || upserted === undefined) {
        return {
          ...this.nothingImported(),
          homeTeam,
          awayTeam,
          competition,
        };
      }

      const written = await this.matchData.writeMatch({
        match: ready.match,
        bracket,
      });
      const ownId = this.eventsImported.matchIdToNominateFrom(written);
      toNominateFrom = ownId === undefined ? [] : [ownId];
      const {
        hiredStarPlayers: _hired,
        awaitingNominationsMatchId: _awaiting,
        ...core
      } = written;
      const imported: TpFetchMatchImportResult = {
        competition,
        homeTeam,
        awayTeam,
        ...core,
        sppAdjustments: this.importResults.result({ imported: 0, errors: [] }),
      };
      if (!upserted.created && !forceMatchBackfill) {
        // An unplayed match has no events to settle its players against.
        const settles =
          ready.match.winner !== undefined &&
          this.eventsImported.eventsImported(core);
        return {
          ...imported,
          sppAdjustments: settles
            ? await this.settleSpp([homeTeam, awayTeam])
            : imported.sppAdjustments,
          ...(toNominateFrom.length > 0 && {
            matchIdsToNominateFrom: toNominateFrom,
          }),
        };
      }
      backfilling = true;
      const participantsBackfill = await this.participantsBackfill.backfill({
        tournamentSlug,
        categoryIds: bracket.tournament.categoryIds,
        era: ready.era,
        session: visit,
        competition: upserted,
        fetchCache,
        ...(onProgress !== undefined && { onProgress }),
      });
      const plannedMatches =
        await this.plannedMatches.importPlannedMatches(bracket);
      const backfilledMatches = await this.matchesBackfill.backfill({
        tournamentSlug,
        era: ready.era,
        session: visit,
        bracket,
        fetchCache,
        ...(onProgress !== undefined && { onProgress }),
      });
      const matchesBackfill = backfilledMatches.result;
      // The backfill covers the requested match too, in its bracket place. It
      // is added last only when the backfill's own import of it was incomplete.
      toNominateFrom = [
        ...new Set([
          ...(backfilledMatches.matchIdsToNominateFrom ?? []),
          ...toNominateFrom,
        ]),
      ];
      const finished =
        participantsBackfill.awardsFetched !== undefined &&
        participantsBackfill.awardsFetched > 0;
      const extraTrophyAwards = finished
        ? await this.finishCompetition({
            tournamentSlug,
            bracket,
            era: ready.era,
            competition: upserted,
            matchesBackfillFailed: backfilledMatches.awardsBlocked,
          })
        : this.importResults.result({ imported: 0, errors: [] });
      const sppAdjustments = await this.settleSpp(
        [homeTeam, awayTeam, ...participantsBackfill.teams],
        backfilledMatches.sppPlayers,
        backfilledMatches.eventFailedPlayerIds,
      );
      return {
        ...imported,
        participantsBackfill,
        plannedMatches,
        matchesBackfill,
        extraTrophyAwards,
        sppAdjustments,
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
        match: this.failed([
          {
            item: { matchId },
            message: `Unexpected error importing match ${matchId}: ${message}`,
          },
        ]),
        ...(toNominateFrom.length > 0 && {
          matchIdsToNominateFrom: toNominateFrom,
        }),
      };
    }
  }

  /**
   * A competition this import backfilled (because it created it, or
   * `forceMatchBackfill` was set) and whose backfill fetched TP's awards is
   * finished: re-upsert it as a finished overlay over the whole
   * bracket's played dates, so its end date is settled in this same run,
   * then award the trophies TP does not record. A failed re-upsert is
   * reported but does not stop the awards, which need only the
   * competition's id. The awards are skipped, with one recorded error, when
   * the match backfill reported blocking errors (any but star player hire
   * errors): a missing match would skew them for good. That never holds back the end date.
   */
  private async finishCompetition({
    tournamentSlug,
    bracket,
    era,
    competition,
    matchesBackfillFailed,
  }: FinishCompetitionOptions): Promise<ImportResult> {
    const errors: ImportError[] = [];
    // The return value is intentionally ignored: a failed re-upsert records
    // its error in `errors`, and the extras need only the competition's id.
    await this.competitionUpsert.upsertCompetition({
      tournament: {
        id: bracket.tournament.id,
        name: bracket.tournament.name,
        slug: tournamentSlug,
        playoffPlaces: bracket.tournament.playoffPlaces,
      },
      playedDates: bracket.playedDates,
      era,
      overlayExisting: true,
      finished: true,
      errors,
    });
    if (matchesBackfillFailed) {
      const skipped =
        this.extraTrophyAwards.skippedForMissingMatches(tournamentSlug);
      return this.failed([...errors, ...skipped.errors]);
    }
    const extras = await this.extraTrophyAwards.computeExtras({
      competitionId: competition.competitionId,
      tournamentSlug,
    });
    return this.importResults.result({
      imported: extras.imported,
      errors: [...errors, ...extras.errors],
    });
  }

  /**
   * Settles the SPP of the given teams' players, and of any extra players
   * given: run last, once their match events are written and no later step
   * re-imports their rosters (which would write TP's raw total back over the
   * settled one). Players in `excludePlayerIds` (those whose match events
   * failed to import) are left unsettled.
   */
  private async settleSpp(
    teams: TpFetchTeamImportResult[],
    extraPlayers: TpPlayerSppFacts[] = [],
    excludePlayerIds?: number[],
  ): Promise<ImportResult> {
    const players = [
      ...teams.flatMap((team) => team.sppPlayers),
      ...extraPlayers,
    ];
    return excludePlayerIds === undefined
      ? this.sppAdjustmentsSync.settle(players)
      : this.sppAdjustmentsSync.settle(players, { excludePlayerIds });
  }

  private failed(errors: ImportError[]): ImportResult {
    return this.importResults.result({ imported: 0, errors });
  }

  /** Every stage reporting nothing imported and no error. */
  private nothingImported(): TpFetchMatchImportResult {
    const nothing = () =>
      this.importResults.result({ imported: 0, errors: [] });
    const noTeam = (): TpFetchTeamImportResult => ({
      team: nothing(),
      players: nothing(),
      era: undefined,
      teamEra: undefined,
      sppPlayers: [],
    });
    return {
      competition: nothing(),
      homeTeam: noTeam(),
      awayTeam: noTeam(),
      starPlayerHires: nothing(),
      match: nothing(),
      participation: nothing(),
      events: nothing(),
      outcome: nothing(),
      sppAdjustments: nothing(),
    };
  }
}

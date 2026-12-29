import type {
  ImportError,
  ImportResult,
} from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import { TpBlockedError } from '@blood-bowl-tracker/scrape-tp';
import { Injectable } from '@nestjs/common';

import type { TpBracket } from './tp-bracket-fetch.service';
import { TpFetchCache } from './tp-fetch-cache';
import type { TpImportProgressListener } from './tp-import-progress';
import type { TpMatchDataImportResult } from './tp-match-data-import.service';
import { TpMatchDataImportService } from './tp-match-data-import.service';
import { TpMatchEventsImportedService } from './tp-match-events-imported.service';
import type { TpPlayerSppFacts } from './tp-player-spp-facts.service';

/** Options for {@link TpCompetitionMatchesBackfillService.backfill}. */
export interface BackfillMatchesOptions {
  /** The competition's tournament, as named in TP's frontend URLs. */
  tournamentSlug: string;
  /** The era the competition is imported under, by name. */
  era: string;
  /** The scrape-tp session every request is paced through. */
  session: TpFetchSession;
  /** The competition's whole bracket, already fetched; never re-fetched here. */
  bracket: TpBracket;
  /**
   * The import run's fetch cache, so a roster or match page already fetched in
   * this run is not fetched again. Every page is fetched when omitted.
   */
  fetchCache?: TpFetchCache;
  /**
   * TP ids of the only matches to import, when not every completed one: the
   * matches stored as planned that TP now shows as played.
   */
  onlyMatchIds?: ReadonlySet<string>;
  /**
   * Told how far the backfill has got: once with `done: 0` before the first
   * completed match, then after each match, whether it imported or failed.
   */
  onProgress?: TpImportProgressListener;
}

/** What {@link TpCompetitionMatchesBackfillService.backfill} reports. */
export interface MatchesBackfillOutcome {
  /** The backfill's counts and errors. */
  result: ImportResult;
  /**
   * The SPP facts of both teams' players of every backfilled match, for the
   * caller to settle once the backfill is over: the backfill re-imports those
   * rosters at TP's raw total, including players seen only in match snapshots.
   */
  sppPlayers: TpPlayerSppFacts[];
  /**
   * The ids, without repeats, of both teams' players of every backfilled
   * match whose events were not imported (a failed team import, an unwritten
   * match row, unlinked participation or event errors): their imported-event
   * sum is incomplete, so the caller must not settle them.
   */
  eventFailedPlayerIds: number[];
  /**
   * Whether a backfilled match reported an error that could leave the
   * competition's matches incomplete or wrong (any stage but star player
   * hires, or a match that threw), so the caller must not compute the extra
   * trophy awards. A failed star player hire is reported in `result` but
   * leaves the match itself imported, so it does not set this.
   */
  awardsBlocked: boolean;
  /**
   * Database ids of the matches the bot should nominate players from: newly
   * recorded as played by a live import, not dealt with yet, and imported with
   * all their events. Left out when there are none.
   */
  matchIdsToNominateFrom?: number[];
}

/**
 * Imports the completed matches of a competition already imported, from
 * TP's live API: each bracket match with a recorded result (or only those of
 * them named in `onlyMatchIds`), one at a time
 * through the caller's session, so TP sees one paced visit rather than a
 * burst. Matches not played yet are skipped. Re-importing a match already
 * imported is harmless, since every write is an upsert.
 */
@Injectable()
export class TpCompetitionMatchesBackfillService {
  constructor(
    private readonly matchData: TpMatchDataImportService,
    private readonly importResults: ImportResultService,
    private readonly eventsImported: TpMatchEventsImportedService,
  ) {}

  /**
   * One result for the whole backfill: `imported` counts the matches whose
   * row was written, and `errors` holds every stage error of every match; the
   * SPP facts of the matches' players come alongside. A match that fails,
   * even by throwing, is reported and the rest are still imported — except
   * for a TP block (`TpBlockedError`), which is rethrown at once so no
   * further match is attempted. Reports its progress through `onProgress`,
   * when given.
   */
  async backfill({
    tournamentSlug,
    era,
    session,
    bracket,
    fetchCache,
    onlyMatchIds,
    onProgress,
  }: BackfillMatchesOptions): Promise<MatchesBackfillOutcome> {
    const completed = bracket.matches.filter(
      ({ id, winner }) =>
        winner !== undefined &&
        (onlyMatchIds === undefined || onlyMatchIds.has(id)),
    );
    let imported = 0;
    const errors: ImportError[] = [];
    const sppPlayers: TpPlayerSppFacts[] = [];
    const eventFailed = new Set<number>();
    const matchIdsToNominateFrom: number[] = [];
    let awardsBlocked = false;
    const total = completed.length;
    onProgress?.({ stage: 'matches', done: 0, total });
    for (const [index, { id: matchId }] of completed.entries()) {
      try {
        const result = await this.matchData.importMatchData({
          matchId,
          tournamentSlug,
          era,
          session,
          bracket,
          fetchCache,
        });
        if (result.match.imported > 0) {
          imported += 1;
        }
        const stageErrors = this.errorsOf(result);
        errors.push(...stageErrors, ...result.starPlayerHires.errors);
        awardsBlocked ||= stageErrors.length > 0;
        const matchPlayers = [
          ...result.homeTeam.sppPlayers,
          ...result.awayTeam.sppPlayers,
        ];
        sppPlayers.push(...matchPlayers);
        if (!this.eventsImported.eventsImported(result)) {
          matchPlayers.forEach(({ playerId }) => eventFailed.add(playerId));
        }
        const toNominateFrom =
          this.eventsImported.matchIdToNominateFrom(result);
        if (toNominateFrom !== undefined) {
          matchIdsToNominateFrom.push(toNominateFrom);
        }
      } catch (error) {
        if (error instanceof TpBlockedError) {
          throw error;
        }
        const message = error instanceof Error ? error.message : String(error);
        awardsBlocked = true;
        errors.push(
          this.importResults.error({
            item: { matchId },
            message: `Unexpected error backfilling match ${matchId}: ${message}`,
          }),
        );
      }
      onProgress?.({ stage: 'matches', done: index + 1, total });
    }
    return {
      result: this.importResults.result({ imported, errors }),
      sppPlayers,
      eventFailedPlayerIds: [...eventFailed],
      awardsBlocked,
      ...(matchIdsToNominateFrom.length > 0 && { matchIdsToNominateFrom }),
    };
  }

  /**
   * Every error one match's import reported, except those of its star player
   * hires, in stage order.
   */
  private errorsOf(result: TpMatchDataImportResult): ImportError[] {
    return [
      result.homeTeam.team,
      result.homeTeam.players,
      result.awayTeam.team,
      result.awayTeam.players,
      result.match,
      result.participation,
      result.events,
      result.outcome,
    ].flatMap((stage) => stage.errors);
  }
}

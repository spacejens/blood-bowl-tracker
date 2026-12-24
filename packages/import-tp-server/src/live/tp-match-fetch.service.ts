import type { ImportError } from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import type { TpMatch } from '@blood-bowl-tracker/parse-tp';
import { MatchParserService } from '@blood-bowl-tracker/parse-tp';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import { TpMatchPathsService } from '@blood-bowl-tracker/tp-paths';
import { Injectable } from '@nestjs/common';

import type { TpFetchCache } from './tp-fetch-cache';
import { TpRequestFetchService } from './tp-request-fetch.service';

/** Options for {@link TpMatchFetchService.fetchMatch}. */
export interface FetchMatchOptions {
  /** TP's match id, as the match page URL shows it: a number in older data, a UUID in newer. */
  matchId: string;
  /** The match's tournament, as named in TP's frontend URLs. */
  tournamentSlug: string;
  /** Where a fetch or parse failure is recorded. */
  errors: ImportError[];
  /** The session to fetch through; a fresh one is started when omitted. */
  session?: TpFetchSession;
  /**
   * The import run's fetch cache: a match already fetched in this run is
   * returned from it without a request, and one fetched and parsed now is
   * added if it has a recorded result.
   * Every call makes its request when omitted.
   */
  fetchCache?: TpFetchCache;
}

@Injectable()
export class TpMatchFetchService {
  constructor(
    private readonly requestFetch: TpRequestFetchService,
    private readonly matchPaths: TpMatchPathsService,
    private readonly matchParser: MatchParserService,
    private readonly importResults: ImportResultService,
  ) {}

  /**
   * Fetch one match from TP's live API, the way TP's own match page does,
   * and parse it. A failed request (network error, TP refusing it) or a
   * response that does not parse as a match is recorded as one ImportError
   * naming the match id, and yields undefined. A TP block
   * (`TpBlockedError`) is rethrown instead, so the whole import stops
   * rather than carrying on against a TP that refuses every request. A match
   * already in the run's `fetchCache` is returned from it, with no request; one
   * with no recorded result is never cached, so each call fetches it anew.
   */
  async fetchMatch({
    matchId,
    tournamentSlug,
    errors,
    session,
    fetchCache,
  }: FetchMatchOptions): Promise<TpMatch | undefined> {
    const cached = fetchCache?.matches.get(matchId);
    if (cached !== undefined) {
      return cached;
    }
    const what = `TP match ${matchId}`;
    const item = { matchId };
    const fetched = await this.requestFetch.fetch({
      request: this.matchPaths.request(
        this.requestFetch.baseUrls(),
        tournamentSlug,
        matchId,
      ),
      what,
      item,
      errors,
      session,
    });
    if (fetched === undefined) {
      return undefined;
    }
    try {
      const match = this.matchParser.parse(fetched.content);
      // A match with no recorded result can gain one during the run.
      if (match.winner !== undefined) {
        fetchCache?.matches.set(matchId, match);
      }
      return match;
    } catch (error) {
      errors.push(
        this.importResults.error({
          item,
          message: `Could not parse ${what}: ${error instanceof Error ? error.message : String(error)}`,
        }),
      );
      return undefined;
    }
  }
}

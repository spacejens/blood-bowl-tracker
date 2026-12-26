import type { ImportError } from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import { RosterParserService } from '@blood-bowl-tracker/parse-tp';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import { TpRosterPathsService } from '@blood-bowl-tracker/tp-paths';
import { Injectable } from '@nestjs/common';

import type { TpFetchCache, TpFetchedRoster } from './tp-fetch-cache';
import { TpRequestFetchService } from './tp-request-fetch.service';

export type { TpFetchedRoster } from './tp-fetch-cache';

/** Options for {@link TpRosterFetchService.fetchRoster}. */
export interface FetchRosterOptions {
  /** TP's roster id, as the team's roster page URL shows it: a number in older data, a UUID in newer. */
  rosterId: string;
  /** Where a fetch or parse failure is recorded. */
  errors: ImportError[];
  /**
   * The session to fetch through, so a caller fetching several rosters paces
   * them as one visit. A fresh session is started when undefined.
   */
  session: TpFetchSession | undefined;
  /**
   * The import run's fetch cache: a roster already fetched in this run is
   * returned from it without a request, and one fetched and parsed now is
   * added. Every call makes its request when undefined.
   */
  fetchCache: TpFetchCache | undefined;
}

@Injectable()
export class TpRosterFetchService {
  constructor(
    private readonly requestFetch: TpRequestFetchService,
    private readonly rosterPaths: TpRosterPathsService,
    private readonly rosterParser: RosterParserService,
    private readonly importResults: ImportResultService,
  ) {}

  /**
   * Fetch one roster from TP's live API, the way TP's own roster page does,
   * and parse it, returning the parsed roster together with the raw
   * response. A failed request (network error, TP refusing it) or a
   * response that does not parse as a roster is recorded as one
   * ImportError naming the roster id, and yields undefined. A TP block
   * (`TpBlockedError`) is rethrown instead, so the whole import stops rather
   * than carrying on against a TP that refuses every request. A roster
   * already in the run's `fetchCache` is returned from it, with no request.
   */
  async fetchRoster({
    rosterId,
    errors,
    session,
    fetchCache,
  }: FetchRosterOptions): Promise<TpFetchedRoster | undefined> {
    const cached = fetchCache?.rosters.get(rosterId);
    if (cached !== undefined) {
      return cached;
    }
    const what = `TP roster ${rosterId}`;
    const item = { rosterId };
    const fetched = await this.requestFetch.fetch({
      request: this.rosterPaths.request(this.requestFetch.baseUrls(), rosterId),
      what,
      item,
      errors,
      session,
    });
    if (fetched === undefined) {
      return undefined;
    }
    try {
      const fetchedRoster: TpFetchedRoster = {
        roster: this.rosterParser.parse(fetched.content),
        content: fetched.content,
      };
      fetchCache?.rosters.set(rosterId, fetchedRoster);
      return fetchedRoster;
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

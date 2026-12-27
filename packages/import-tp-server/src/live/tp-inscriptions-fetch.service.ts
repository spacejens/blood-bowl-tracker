import type { ImportError } from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import type { TpInscriptionTeam } from '@blood-bowl-tracker/parse-tp';
import { InscriptionsParserService } from '@blood-bowl-tracker/parse-tp';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import { TpFetcherService } from '@blood-bowl-tracker/scrape-tp';
import { TpTournamentPathsService } from '@blood-bowl-tracker/tp-paths';
import { Injectable } from '@nestjs/common';

import { TpRequestFetchService } from './tp-request-fetch.service';

/** Options for {@link TpInscriptionsFetchService.fetchParticipants}. */
export interface FetchParticipantsOptions {
  /** The tournament, as named in TP's frontend URLs. */
  tournamentSlug: string;
  /** The tournament's category ids: inscriptions are requested per category. */
  categoryIds: number[];
  /** Where a fetch or parse failure is recorded. */
  errors: ImportError[];
  /** The session to fetch through; a fresh one is started when omitted. */
  session?: TpFetchSession;
}

@Injectable()
export class TpInscriptionsFetchService {
  constructor(
    private readonly requestFetch: TpRequestFetchService,
    private readonly fetcher: TpFetcherService,
    private readonly tournamentPaths: TpTournamentPathsService,
    private readonly inscriptionsParser: InscriptionsParserService,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
  ) {}

  /**
   * Fetch every category's registered participants, the way TP's own
   * players page does, and return every registration's TP roster id with its
   * inscription id where it has one, in first-seen order. A team registered
   * in two categories is listed once per inscription, so an award through
   * either one links it; a registration repeated with the same inscription
   * id, or with none, is listed once. A registration that has an inscription id
   * in one category and none in another is listed twice, once per key; that is
   * harmless, since the roster backfill removes duplicate roster ids and the
   * award linker ignores entries without an inscription id. Deduping the teams themselves is the
   * caller's job. Any request that fails or does not parse records one ImportError and
   * yields undefined: a partial list would silently leave registered teams
   * unlinked. A TP block (`TpBlockedError`) is
   * rethrown instead, so the whole import stops rather than carrying on
   * against a TP that refuses every request.
   */
  async fetchParticipants({
    tournamentSlug,
    categoryIds,
    errors,
    session,
  }: FetchParticipantsOptions): Promise<TpInscriptionTeam[] | undefined> {
    const visit = session ?? this.fetcher.createSession();
    const baseUrls = this.requestFetch.baseUrls();
    // Keyed by inscription and roster id: every distinct association is kept.
    const teams = new Map<string, TpInscriptionTeam>();
    for (const categoryId of categoryIds) {
      const request = this.tournamentPaths.inscriptionsRequest(
        baseUrls,
        tournamentSlug,
        categoryId,
      );
      const item = { tournamentSlug, path: request.path };
      const what = `TP inscriptions of category ${categoryId} of tournament ${tournamentSlug}`;
      const fetched = await this.requestFetch.fetch({
        request,
        what,
        item,
        errors,
        session: visit,
      });
      if (fetched === undefined) {
        return undefined;
      }
      try {
        for (const team of this.inscriptionsParser.parseInscriptionTeams(
          fetched.content,
        )) {
          const key = `${String(team.inscriptionId)}\t${team.rosterId}`;
          if (!teams.has(key)) {
            teams.set(key, team);
          }
        }
      } catch (error) {
        errors.push(
          this.importResults.error({
            item,
            message: `Could not parse ${what}: ${this.recorder.messageOf(error)}`,
          }),
        );
        return undefined;
      }
    }
    return teams.values().toArray();
  }
}

import type {
  ImportError,
  ImportResult,
  TpOfficialTeamsImportResult,
} from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import {
  TpBlockedError,
  TpFetcherService,
} from '@blood-bowl-tracker/scrape-tp';
import { TpOfficialTeamsPathsService } from '@blood-bowl-tracker/tp-paths';
import { Injectable } from '@nestjs/common';

import { TpOfficialTeamsImportService } from '../official-teams/tp-official-teams-import.service';
import { TpOfficialTeamsFetchService } from './tp-official-teams-fetch.service';

/** Options for {@link TpFetchOfficialTeamsImportService.importOfficialTeams}. */
export interface ImportFetchOfficialTeamsOptions {
  /**
   * The scrape-tp session to fetch through, so every rules set's request is
   * paced as one visit to the teams page. A fresh session is started when
   * omitted.
   */
  session?: TpFetchSession;
}

/** Options for importing one rules set's official team list. */
interface ImportRulesSetOptions {
  rulesSet: string;
  session: TpFetchSession | undefined;
}

/** What importing one rules set's official team list did. */
export interface TpFetchOfficialTeamsRulesSetResult {
  rulesSet: string;
  /**
   * The fetch: how many races it returned, and its failures -- plus any
   * unexpected failure while writing, which leaves `write` undefined.
   */
  fetch: ImportResult;
  /** The write, one result per stage; undefined when nothing was written. */
  write: TpOfficialTeamsImportResult | undefined;
}

/** What one live official-teams import did, per rules set. */
export interface TpFetchOfficialTeamsImportResult {
  rulesSets: TpFetchOfficialTeamsRulesSetResult[];
}

@Injectable()
export class TpFetchOfficialTeamsImportService {
  constructor(
    private readonly fetcher: TpFetcherService,
    private readonly officialTeamsPaths: TpOfficialTeamsPathsService,
    private readonly officialTeamsFetch: TpOfficialTeamsFetchService,
    private readonly officialTeamsImport: TpOfficialTeamsImportService,
    private readonly importResults: ImportResultService,
  ) {}

  /**
   * Import TP's official team list live, for every rules set TP has an id
   * for: TP's teams page is one page with a tab per rules set, so one import
   * covers them all. Each rules set is fetched through one shared session,
   * parsed, then written in-process through the same TpOfficialTeamsImportService
   * `tpOfficialTeams.import` uses, under TP's external system.
   * Every failure is reported in that rules set's result, never thrown, and
   * never stops the other rules sets. A TP block (`TpBlockedError`) is the
   * one exception: it is rethrown at once, so no further rules set is
   * attempted against a TP that refuses every request.
   */
  async importOfficialTeams({
    session,
  }: ImportFetchOfficialTeamsOptions = {}): Promise<TpFetchOfficialTeamsImportResult> {
    let visit = session;
    const rulesSets: TpFetchOfficialTeamsRulesSetResult[] = [];
    for (const rulesSet of this.officialTeamsPaths.knownRulesSets()) {
      const outcome = await this.importRulesSet({
        rulesSet,
        session: visit,
      });
      rulesSets.push(outcome.result);
      visit = outcome.session;
    }
    return { rulesSets };
  }

  private async importRulesSet({
    rulesSet,
    session,
  }: ImportRulesSetOptions): Promise<{
    result: TpFetchOfficialTeamsRulesSetResult;
    session: TpFetchSession | undefined;
  }> {
    const errors: ImportError[] = [];
    try {
      const visit = session ?? this.fetcher.createSession();
      const races = await this.officialTeamsFetch.fetchOfficialTeams({
        rulesSet,
        errors,
        session: visit,
      });
      if (races === undefined) {
        return { result: this.notWritten(rulesSet, errors), session: visit };
      }
      const write = await this.officialTeamsImport.importOfficialTeams({
        rulesSet,
        races,
      });
      return {
        result: {
          rulesSet,
          fetch: this.importResults.result({
            imported: races.length,
            errors,
          }),
          write,
        },
        session: visit,
      };
    } catch (error) {
      if (error instanceof TpBlockedError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      errors.push(
        this.importResults.error({
          item: { rulesSet },
          message: `Unexpected error importing TP's official team list for rules set ${rulesSet}: ${message}`,
        }),
      );
      return { result: this.notWritten(rulesSet, errors), session };
    }
  }

  private notWritten(
    rulesSet: string,
    errors: ImportError[],
  ): TpFetchOfficialTeamsRulesSetResult {
    return {
      rulesSet,
      fetch: this.importResults.result({ imported: 0, errors }),
      write: undefined,
    };
  }
}

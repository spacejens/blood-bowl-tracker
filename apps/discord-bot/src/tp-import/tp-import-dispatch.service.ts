import { GameEventOriginContextService } from '@blood-bowl-tracker/game-events';
import type {
  TpFetchCompetitionImportResult,
  TpFetchMatchImportResult,
  TpFetchMatchTeamsImportResult,
  TpFetchOfficialTeamsImportResult,
  TpFetchTeamImportResult,
  TpImportProgressListener,
} from '@blood-bowl-tracker/import-tp-server';
import {
  TpFetchCompetitionImportService,
  TpFetchMatchImportService,
  TpFetchMatchTeamsImportService,
  TpFetchOfficialTeamsImportService,
  TpFetchTeamImportService,
} from '@blood-bowl-tracker/import-tp-server';
import type { TpPageClassification } from '@blood-bowl-tracker/tp-paths';
import { Injectable } from '@nestjs/common';

import { NominationImportService } from '../nominations/nomination-import.service';

/** A classified TP page this bot knows how to import. */
type ImportableTpPage = Exclude<TpPageClassification, { kind: 'unknown' }>;

/** A match page, and whether a match not played yet may be imported from it. */
type MatchTarget = Extract<ImportableTpPage, { kind: 'match' }> & {
  /**
   * Store a match TP records no result for as a planned match. Left out,
   * such a match is refused: right for a caller that knows the match ended.
   */
  acceptUnplayed?: boolean;
};

/**
 * What to import: a classified TP page (a match page may say whether an
 * unplayed match is accepted), or — for a caller that knows a match is only
 * starting, such as the TP feed — just that match's two teams, which a match
 * page cannot express because importing one imports the match too; or a
 * competition to import only if it was never imported, for a caller that
 * learns a competition was announced, such as the TP feed's news post.
 */
export type TpImportTarget =
  | Exclude<ImportableTpPage, { kind: 'match' }>
  | MatchTarget
  | { kind: 'matchTeams'; tournamentSlug: string; matchId: string }
  | { kind: 'newCompetition'; tournamentSlug: string };

/** What importing one TP page did, with the ids that identify the page. */
export type TpImportOutcome =
  | {
      kind: 'competition';
      tournamentSlug: string;
      result: TpFetchCompetitionImportResult;
    }
  | {
      kind: 'match';
      tournamentSlug: string;
      matchId: string;
      result: TpFetchMatchImportResult;
    }
  | {
      kind: 'matchTeams';
      tournamentSlug: string;
      matchId: string;
      result: TpFetchMatchTeamsImportResult;
    }
  | { kind: 'roster'; rosterId: string; result: TpFetchTeamImportResult }
  | { kind: 'officialTeams'; result: TpFetchOfficialTeamsImportResult };

/** Options for {@link TpImportDispatchService.dispatch}. */
export interface DispatchTpImportOptions {
  page: TpImportTarget;
  /**
   * The era to import under. Omitted, each import resolves it itself. The
   * official team list has no era and ignores it.
   */
  era?: string;
  /**
   * Redo the competition backfill even though the competition already
   * exists: for a match page, the match import's backfill of the
   * competition; for a competition page, its match backfill. Other kinds of
   * page ignore it.
   */
  forceMatchBackfill?: boolean;
  /**
   * Told how far a long import has got: a competition import's teams and
   * match backfill, or the backfill a match import runs for a new
   * competition. Other kinds of page report nothing.
   */
  onProgress?: TpImportProgressListener;
}

/**
 * Imports one classified TP page through the matching
 * packages/import-tp-server entry point, in-process, under the configured TP
 * external system name. Independent of Discord, so anything that learns of a
 * TP page (a slash command, feed monitoring) imports it the same way. Every
 * entry point reports failures in its result rather than throwing, and this
 * passes them through untouched.
 *
 * A competition's scores page imports that competition and forces every
 * completed match of it to be backfilled; a plain competition page backfills
 * matches only for a competition imported for the first time. A `matchTeams`
 * target imports only a match's two teams, whatever state the match is in. A
 * `newCompetition` target imports a competition page only if that competition
 * was never imported (`onlyIfNew`).
 *
 * Game events published by an import carry the `tp-live` origin. Once an
 * import has finished, nominations are told which competition it was for and
 * which matches to nominate from, without the import waiting for them.
 */
@Injectable()
export class TpImportDispatchService {
  constructor(
    private readonly competitionImport: TpFetchCompetitionImportService,
    private readonly matchImport: TpFetchMatchImportService,
    private readonly matchTeamsImport: TpFetchMatchTeamsImportService,
    private readonly teamImport: TpFetchTeamImportService,
    private readonly officialTeamsImport: TpFetchOfficialTeamsImportService,
    private readonly originContext: GameEventOriginContextService,
    private readonly nominations: NominationImportService,
  ) {}

  /**
   * Runs the import under the `tp-live` game event origin, then lets
   * nominations react to what it stored, in the background.
   */
  async dispatch(options: DispatchTpImportOptions): Promise<TpImportOutcome> {
    const outcome = await this.originContext.run('tp-live', () =>
      this.route(options),
    );
    // Not awaited, so a stalled query cannot hold up the import; it never
    // rejects.
    void this.nominations.afterImport(
      'tournamentSlug' in outcome ? outcome.tournamentSlug : undefined,
      outcome.kind === 'competition' || outcome.kind === 'match'
        ? (outcome.result.matchIdsToNominateFrom ?? [])
        : [],
    );
    return outcome;
  }

  private async route({
    page,
    era,
    forceMatchBackfill,
    onProgress,
  }: DispatchTpImportOptions): Promise<TpImportOutcome> {
    // Each entry point takes an absent key, not one holding `undefined`.
    const eraOption = { ...(era !== undefined && { era }) };
    const progressOption = { ...(onProgress !== undefined && { onProgress }) };
    switch (page.kind) {
      case 'competition':
      case 'competitionScores':
        return {
          kind: 'competition',
          tournamentSlug: page.tournamentSlug,
          result: await this.competitionImport.importCompetition({
            tournamentSlug: page.tournamentSlug,
            ...eraOption,
            forceMatchBackfill:
              page.kind === 'competitionScores' || forceMatchBackfill === true,
            ...progressOption,
          }),
        };
      case 'newCompetition':
        return {
          kind: 'competition',
          tournamentSlug: page.tournamentSlug,
          result: await this.competitionImport.importCompetition({
            tournamentSlug: page.tournamentSlug,
            ...eraOption,
            // A forced backfill is a retry after a TP block interrupted this
            // import's own backfill: the competition exists now, created by
            // that attempt, so "only if new" would wrongly skip it.
            onlyIfNew: forceMatchBackfill !== true,
            forceMatchBackfill: forceMatchBackfill === true,
            ...progressOption,
          }),
        };
      case 'match':
        return {
          kind: 'match',
          tournamentSlug: page.tournamentSlug,
          matchId: page.matchId,
          result: await this.matchImport.importMatch({
            matchId: page.matchId,
            tournamentSlug: page.tournamentSlug,
            ...eraOption,
            ...(forceMatchBackfill !== undefined && { forceMatchBackfill }),
            ...(page.acceptUnplayed !== undefined && {
              acceptUnplayed: page.acceptUnplayed,
            }),
            ...progressOption,
          }),
        };
      case 'matchTeams':
        return {
          kind: 'matchTeams',
          tournamentSlug: page.tournamentSlug,
          matchId: page.matchId,
          result: await this.matchTeamsImport.importMatchTeams({
            matchId: page.matchId,
            tournamentSlug: page.tournamentSlug,
            ...eraOption,
          }),
        };
      case 'roster':
        return {
          kind: 'roster',
          rosterId: page.rosterId,
          result: await this.teamImport.importTeam({
            rosterId: page.rosterId,
            ...eraOption,
          }),
        };
      case 'officialTeams':
        return {
          kind: 'officialTeams',
          result: await this.officialTeamsImport.importOfficialTeams(),
        };
    }
  }
}

import type {
  ImportError,
  ImportResult,
  TpBracketMatch,
  TpMatchImportResult,
} from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import type { TpMatch, TpPlayedMatch } from '@blood-bowl-tracker/parse-tp';
import { MatchParserService } from '@blood-bowl-tracker/parse-tp';
import { Injectable } from '@nestjs/common';

import { TpMatchEventsUpsertService } from './events/tp-match-events-upsert.service';
import { TpMatchContextService } from './tp-match-context.service';
import { TpMatchOutcomeService } from './tp-match-outcome.service';
import { TpMatchUpsertService } from './tp-match-upsert.service';
import { TpPlannedMatchUpsertService } from './tp-planned-match-upsert.service';
import type { TpStarPlayerHiresOutcome } from './tp-star-player-hires.service';
import { TpStarPlayerHiresService } from './tp-star-player-hires.service';

/** Options for {@link TpMatchImportService.importMatch}. */
export interface ImportMatchOptions {
  match: TpMatch;
  /** Every match in the match's competition, the match itself included. */
  bracket: TpBracketMatch[];
  /** How many teams go on to the playoffs; undefined when TP does not say. */
  playoffPlaces: number | undefined;
  /**
   * Whether part of the bracket that could come before other playoff matches
   * is missing or could not be read, so that their stages cannot be
   * told.
   */
  stagesUncertain: boolean | undefined;
  /** TP's id of the match's competition, which must already be imported. */
  competitionTpId: number;
  /**
   * Mark the match as awaiting bot nominations if this import is what records
   * it as played, and return its id while it is marked. For live imports only.
   */
  markForBotNominations?: boolean;
}

/**
 * What importing one match did. Only a live import gets the extra id, so it
 * is not part of the `tpMatches.import` contract.
 */
export interface TpMatchCoreImportResult extends TpMatchImportResult {
  /**
   * The match's database id, when it awaits bot nominations. Present only
   * when `markForBotNominations` was set.
   */
  awaitingNominationsMatchId?: number;
}

/**
 * Options for {@link TpMatchImportService.importRawMatch}. The bulk import
 * goes through it, so it cannot mark a match for bot nominations.
 */
export interface ImportRawMatchOptions extends Omit<
  ImportMatchOptions,
  'match' | 'markForBotNominations'
> {
  /** One TP match exactly as TP's API returns it. */
  content: unknown;
}

/** Options for {@link TpMatchImportService.notImported}. */
interface NotImportedOptions {
  matchErrors: ImportError[];
  /** The hires already imported, when the context resolved. */
  hires?: TpStarPlayerHiresOutcome;
}

/**
 * Imports one TP match straight into the database: the shared core of the
 * live import (TpFetchMatchImportService) and the `tpMatches.import`
 * procedure tools/import-tp's bulk run calls once per match file. The
 * match's competition and both teams must already be imported. Every
 * failure is reported in the returned results rather than thrown, except an
 * unexpected database error, which propagates to the caller.
 */
@Injectable()
export class TpMatchImportService {
  constructor(
    private readonly matchParser: MatchParserService,
    private readonly context: TpMatchContextService,
    private readonly matchUpsert: TpMatchUpsertService,
    private readonly eventsUpsert: TpMatchEventsUpsertService,
    private readonly outcome: TpMatchOutcomeService,
    private readonly starPlayerHires: TpStarPlayerHiresService,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
    private readonly plannedMatches: TpPlannedMatchUpsertService,
  ) {}

  /** {@link importMatch}, for match JSON not parsed yet. */
  async importRawMatch({
    content,
    ...options
  }: ImportRawMatchOptions): Promise<TpMatchImportResult> {
    let match: TpMatch;
    try {
      match = this.matchParser.parse(content);
    } catch (error) {
      return this.notImported({
        matchErrors: [
          this.importResults.error({
            item: { competition: options.competitionTpId },
            message: `Could not parse TP match: ${this.recorder.messageOf(error)}`,
          }),
        ],
      });
    }
    return this.importMatch({ match, ...options });
  }

  /**
   * Resolves the match's context, imports the star players either team hired
   * through its inducements (TpStarPlayerHiresService; once the context
   * resolves, whether or not the match row is then written), upserts the match,
   * links its teams, then imports its events and resolves its outcome. A stage
   * whose prerequisite failed is not attempted and reports nothing imported:
   * nothing is imported without a context or a match row, and events and
   * outcome need the match's teams linked. A match TP records no winner for
   * takes the planned path instead (TpPlannedMatchUpsertService): it is
   * stored as not yet played. Nothing is imported for the other stages.
   */
  async importMatch({
    match,
    bracket,
    playoffPlaces,
    stagesUncertain,
    competitionTpId,
    markForBotNominations,
  }: ImportMatchOptions): Promise<TpMatchCoreImportResult> {
    const { playedDate } = match;
    if (playedDate === undefined) {
      const outside = this.matchUpsert.outsideBracketError({ match, bracket });
      if (outside !== undefined) {
        return this.notImported({ matchErrors: [outside] });
      }
      return {
        ...this.notImported({ matchErrors: [] }),
        ...(await this.plannedMatches.importPlannedMatch({
          match,
          bracket,
          playoffPlaces,
          stagesUncertain,
          competitionTpId,
        })),
      };
    }
    const played: TpPlayedMatch = { ...match, playedDate };
    const matchErrors: ImportError[] = [];
    const context = await this.context.resolve({
      match,
      competitionTpId,
      errors: matchErrors,
    });
    if (context === undefined) {
      return this.notImported({ matchErrors });
    }
    const hires = await this.starPlayerHires.importHires({ match, context });
    const hireStages = {
      starPlayerHires: hires.result,
      hiredStarPlayers: hires.hiredStarPlayers,
    };
    const upserted = await this.matchUpsert.upsertMatch({
      match: played,
      bracket,
      playoffPlaces,
      stagesUncertain,
      context,
      errors: matchErrors,
      ...(markForBotNominations !== undefined && { markForBotNominations }),
    });
    if (upserted === undefined) {
      return this.notImported({ matchErrors, hires });
    }
    const { matchId } = upserted;
    const awaiting = {
      ...(markForBotNominations === true &&
        upserted.awaitsBotNominations && {
          awaitingNominationsMatchId: matchId,
        }),
    };
    const matchResult = this.importResults.result({
      imported: 1,
      errors: matchErrors,
    });

    const participationErrors: ImportError[] = [];
    const linked = await this.matchUpsert.syncParticipation({
      match,
      context,
      errors: participationErrors,
    });
    const participation = this.importResults.result({
      imported: linked ? 1 : 0,
      errors: participationErrors,
    });
    if (!linked) {
      return {
        match: matchResult,
        participation,
        ...hireStages,
        events: this.nothing(),
        outcome: this.nothing(),
        ...awaiting,
      };
    }

    const eventErrors: ImportError[] = [];
    const eventsImported = await this.eventsUpsert.upsertEvents({
      match,
      matchId,
      context,
      errors: eventErrors,
    });
    const outcomeErrors: ImportError[] = [];
    const resolved = await this.outcome.resolveOutcome({
      match,
      matchId,
      context,
      errors: outcomeErrors,
    });
    return {
      match: matchResult,
      participation,
      ...hireStages,
      events: this.importResults.result({
        imported: eventsImported,
        errors: eventErrors,
      }),
      outcome: this.importResults.result({
        imported: resolved ? 1 : 0,
        errors: outcomeErrors,
      }),
      ...awaiting,
    };
  }

  private notImported({
    matchErrors,
    hires,
  }: NotImportedOptions): TpMatchImportResult {
    return {
      match: this.importResults.result({ imported: 0, errors: matchErrors }),
      participation: this.nothing(),
      starPlayerHires: hires?.result ?? this.nothing(),
      hiredStarPlayers: hires?.hiredStarPlayers ?? [],
      events: this.nothing(),
      outcome: this.nothing(),
    };
  }

  private nothing(): ImportResult {
    return this.importResults.result({ imported: 0, errors: [] });
  }
}

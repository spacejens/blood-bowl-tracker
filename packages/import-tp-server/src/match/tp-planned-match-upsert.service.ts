import type {
  ImportError,
  ImportResult,
} from '@blood-bowl-tracker/api-contract';
import { MatchesService } from '@blood-bowl-tracker/game-data';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { Injectable } from '@nestjs/common';

import { TpMatchContextService } from './tp-match-context.service';
import { TpMatchUpsertService } from './tp-match-upsert.service';

/** The phase order of a competition's main phase. */
const MAIN_PHASE_ORDER = 1;

/**
 * One TP match with no recorded result, as its own page or its phase's
 * fixture list shows it. A parsed `TpMatch` is one too.
 */
export interface TpPlannedMatch {
  id: string;
  name: string;
  /** The phase's 1-based order within the tournament. */
  phaseOrder: number;
  homeTeamTpId: string;
  awayTeamTpId: string;
  homeTeamLegacyTpId?: string;
  awayTeamLegacyTpId?: string;
  /** When TP plans it to be played; absent when no time is set. */
  scheduledDate?: Date;
}

/** Options for {@link TpPlannedMatchUpsertService.importPlannedMatch}. */
export interface ImportPlannedMatchOptions {
  match: TpPlannedMatch;
  /** TP's id of the match's competition, which must already be imported. */
  competitionTpId: number;
}

/** What storing one planned match did. */
export interface PlannedMatchImportResult {
  match: ImportResult;
  /** Linking both teams to the match and to its competition. */
  participation: ImportResult;
  /**
   * Set when the match was skipped on purpose because it is not a main-phase
   * match: nothing was stored, and that is not a failure.
   */
  plannedMatchNotRecorded?: true;
}

/**
 * Stores an unplayed TP match as a match not yet played: no events, outcome
 * or star player hires. The live imports (from fixture lists) and the bulk
 * import (from match files) both write planned matches through it.
 */
@Injectable()
export class TpPlannedMatchUpsertService {
  constructor(
    private readonly context: TpMatchContextService,
    private readonly matchUpsert: TpMatchUpsertService,
    private readonly matches: MatchesService,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
  ) {}

  /**
   * Upserts the match under its TP match id, the id its played version is
   * later completed under, and links exactly its two current teams, replacing
   * any TP has changed. A match flagged as removed is restored. TP's schedule
   * replaces the stored one: a match TP gives no date has its stored date
   * cleared. A match already stored as played stays played. Only a main-phase
   * match is stored: a later phase's category often cannot be told before the
   * matches leading to it are played, so such a match is skipped with no error
   * and marked `plannedMatchNotRecorded`. A competition or team that cannot be
   * resolved records one error.
   */
  async importPlannedMatch({
    match,
    competitionTpId,
  }: ImportPlannedMatchOptions): Promise<PlannedMatchImportResult> {
    if (match.phaseOrder !== MAIN_PHASE_ORDER) {
      return { ...this.notImported([]), plannedMatchNotRecorded: true };
    }
    const matchErrors: ImportError[] = [];
    const context = await this.context.resolve({
      match,
      competitionTpId,
      errors: matchErrors,
    });
    if (context === undefined) {
      return this.notImported(matchErrors);
    }
    const upserted = await this.recorder.record({
      run: () =>
        this.matches.upsert({
          competitionId: context.competitionId,
          scheduledAt: match.scheduledDate ?? null,
          name: match.name,
          category: 'normal',
          externalIds: [
            { externalSystemId: context.tpSystemId, externalId: match.id },
          ],
          teamEraIds: [],
        }),
      item: { match: match.id },
      errors: matchErrors,
      buildErrorMessage: (error) =>
        `Failed to upsert planned match ${match.id}: ${this.recorder.messageOf(error)}`,
    });
    if (upserted === undefined) {
      return this.notImported(matchErrors);
    }
    const participationErrors: ImportError[] = [];
    const linked = await this.matchUpsert.syncPlannedParticipation({
      match,
      matchId: upserted.match.id,
      context,
      errors: participationErrors,
    });
    return {
      match: this.importResults.result({ imported: 1, errors: matchErrors }),
      participation: this.importResults.result({
        imported: linked ? 1 : 0,
        errors: participationErrors,
      }),
    };
  }

  private notImported(matchErrors: ImportError[]): PlannedMatchImportResult {
    return {
      match: this.importResults.result({ imported: 0, errors: matchErrors }),
      participation: this.importResults.result({ imported: 0, errors: [] }),
    };
  }
}

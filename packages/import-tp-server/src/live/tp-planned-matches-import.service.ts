import type {
  ImportError,
  ImportResult,
} from '@blood-bowl-tracker/api-contract';
import { TP_EXTERNAL_SYSTEM } from '@blood-bowl-tracker/domain-enums';
import {
  ExternalSystemsService,
  MatchesService,
} from '@blood-bowl-tracker/game-data';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import { Injectable } from '@nestjs/common';

import { TpPlannedMatchUpsertService } from '../match/tp-planned-match-upsert.service';
import type { TpBracket } from './tp-bracket-fetch.service';

/** Options for {@link TpPlannedMatchesImportService.completedMatchIds}. */
export interface CompletedMatchIdsOptions {
  /** The competition's whole bracket, already fetched. */
  bracket: TpBracket;
  /** The stored competition's database id. */
  competitionId: number;
}

/**
 * A live import's handling of matches not played yet. Works from the bracket
 * the import has already fetched, so it makes no TP request of its own.
 */
@Injectable()
export class TpPlannedMatchesImportService {
  constructor(
    private readonly plannedMatches: TpPlannedMatchUpsertService,
    private readonly matches: MatchesService,
    private readonly externalSystems: ExternalSystemsService,
    private readonly importResults: ImportResultService,
  ) {}

  /**
   * Stores every unplayed main-phase match of the bracket, refreshing the date
   * of one already stored. The competition and its registered teams must
   * already be imported. `imported` counts the matches written; one that fails, even by
   * throwing, is reported and the rest are still written.
   */
  async importPlannedMatches(bracket: TpBracket): Promise<ImportResult> {
    let imported = 0;
    const errors: ImportError[] = [];
    for (const match of bracket.unplayedMatches) {
      try {
        const result = await this.plannedMatches.importPlannedMatch({
          match,
          competitionTpId: bracket.tournament.id,
        });
        imported += result.match.imported;
        errors.push(...result.match.errors, ...result.participation.errors);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push(
          this.importResults.error({
            item: { matchId: match.id },
            message: `Unexpected error importing planned match ${match.id}: ${message}`,
          }),
        );
      }
    }
    return this.importResults.result({ imported, errors });
  }

  /**
   * The TP ids of the matches stored as not yet played, removed ones
   * included, that the bracket shows a result for: the ones a
   * completed-matches backfill completes.
   */
  async completedMatchIds({
    bracket,
    competitionId,
  }: CompletedMatchIdsOptions): Promise<Set<string>> {
    // ExternalSystemsService has no lookup that does not create; the row
    // exists already, since the competition was imported under it.
    const { system } = await this.externalSystems.upsert(TP_EXTERNAL_SYSTEM);
    const unplayed = new Set(
      await this.matches.findUnplayedExternalIds({
        competitionId,
        externalSystemId: system.id,
      }),
    );
    return new Set(
      bracket.matches
        .filter(({ id, winner }) => winner !== undefined && unplayed.has(id))
        .map(({ id }) => id),
    );
  }
}

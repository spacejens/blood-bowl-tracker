import type {
  ImportError,
  ImportResult,
} from '@blood-bowl-tracker/api-contract';
import { TP_EXTERNAL_SYSTEM } from '@blood-bowl-tracker/domain-enums';
import {
  ExternalSystemsService,
  MatchesService,
  PlannedMatchesService,
} from '@blood-bowl-tracker/game-data';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import { Injectable, Logger } from '@nestjs/common';

import { TpPlannedMatchUpsertService } from '../match/tp-planned-match-upsert.service';
import type { TpBracket } from './tp-bracket-fetch.service';

/** Options for {@link TpPlannedMatchesImportService.completedMatchIds}. */
export interface CompletedMatchIdsOptions {
  /** The competition's whole bracket, already fetched. */
  bracket: TpBracket;
  /** The stored competition's database id. */
  competitionId: number;
}

/** Options for {@link TpPlannedMatchesImportService.syncPlannedMatches}. */
export interface SyncPlannedMatchesOptions extends CompletedMatchIdsOptions {
  /** The tournament, as named in TP's frontend URLs, for messages. */
  tournamentSlug: string;
}

/** What storing and removing a competition's planned matches did. */
export interface TpPlannedMatchesResult extends ImportResult {
  /** How many stored planned matches were removed: TP no longer lists them. */
  removed: number;
}

/**
 * A live import's handling of matches not played yet. Works from the bracket
 * the import has already fetched, so it makes no TP request of its own.
 */
@Injectable()
export class TpPlannedMatchesImportService {
  private readonly logger = new Logger(TpPlannedMatchesImportService.name);

  constructor(
    private readonly plannedMatches: TpPlannedMatchUpsertService,
    private readonly matches: MatchesService,
    private readonly externalSystems: ExternalSystemsService,
    private readonly importResults: ImportResultService,
    private readonly removal: PlannedMatchesService,
  ) {}

  /**
   * Stores every unplayed match of the bracket, refreshing the date of one
   * already stored. The competition and its registered teams must already be
   * imported. `imported` counts the matches written; one that fails, even by
   * throwing, or whose playoff stage cannot be told is reported, and the rest
   * are still written.
   */
  async importPlannedMatches(bracket: TpBracket): Promise<ImportResult> {
    let imported = 0;
    const errors: ImportError[] = [];
    for (const match of bracket.unplayedMatches) {
      try {
        const result = await this.plannedMatches.importPlannedMatch({
          match,
          bracket: bracket.matches,
          playoffPlaces: bracket.tournament.playoffPlaces,
          stagesUncertain: bracket.stagesUncertain,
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
   * Stores the bracket's planned matches as {@link importPlannedMatches}
   * does, then flags as removed the competition's stored ones the bracket no
   * longer lists. Removal needs a complete bracket: with an incomplete one it
   * is skipped with a logged warning rather than an error, since a tournament
   * may legitimately have an undrawn phase. A failed removal is one error
   * beside the stored matches.
   */
  async syncPlannedMatches(
    options: SyncPlannedMatchesOptions,
  ): Promise<TpPlannedMatchesResult> {
    const stored = await this.importPlannedMatches(options.bracket);
    const { tournamentSlug } = options;
    if (!options.bracket.complete) {
      this.logger.warn(
        `Not removing planned matches of competition ${tournamentSlug}: its fixture lists are incomplete`,
      );
      return { ...stored, removed: 0 };
    }
    try {
      return { ...stored, removed: await this.removeUnlisted(options) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const failure = this.importResults.error({
        item: { tournamentSlug },
        message: `Unexpected error removing the planned matches TP no longer lists of competition ${tournamentSlug}: ${message}`,
      });
      return {
        ...this.importResults.result({
          imported: stored.imported,
          errors: [...stored.errors, failure],
        }),
        removed: 0,
      };
    }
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
    const unplayed = new Set(
      await this.matches.findUnplayedExternalIds({
        competitionId,
        externalSystemId: await this.tpSystemId(),
      }),
    );
    return new Set(
      bracket.matches
        .filter(({ id, winner }) => winner !== undefined && unplayed.has(id))
        .map(({ id }) => id),
    );
  }

  /** Removes and logs the matches the bracket does not list; counts them. */
  private async removeUnlisted({
    bracket,
    competitionId,
    tournamentSlug,
  }: SyncPlannedMatchesOptions): Promise<number> {
    const removed = await this.removal.removeUnlisted({
      competitionId,
      externalSystemId: await this.tpSystemId(),
      listedExternalIds: new Set(bracket.matches.map(({ id }) => id)),
      storedBefore: bracket.fetchStartedAt,
    });
    for (const { externalIds } of removed) {
      this.logger.log(
        `Removed planned match ${externalIds.join(', ')} of competition ${tournamentSlug}: TP no longer lists it`,
      );
    }
    return removed.length;
  }

  private async tpSystemId(): Promise<number> {
    // ExternalSystemsService has no lookup that does not create; the row
    // exists already, since the competition was imported under it.
    const { system } = await this.externalSystems.upsert(TP_EXTERNAL_SYSTEM);
    return system.id;
  }
}

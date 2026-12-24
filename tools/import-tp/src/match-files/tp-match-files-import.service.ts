import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT } from '@blood-bowl-tracker/api-client';
import type {
  TpBracketMatch,
  TpMatchImportResult,
} from '@blood-bowl-tracker/api-contract';
import type { ImportError, ImportResult } from '@blood-bowl-tracker/import';
import {
  ImportResultService,
  ImportRunnerService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import';
import type { TpMatch, TpTournament } from '@blood-bowl-tracker/parse-tp';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Inject, Injectable } from '@nestjs/common';

import { TpSourceReader } from '../source/tp-source-reader';

/**
 * How many playoff matches a whole bracket has, by the tournament's number of
 * playoff places. Classification reports any other number of places itself.
 */
const PLAYOFF_MATCHES_BY_PLACES: ReadonlyMap<number, number> = new Map([
  [6, 6],
  [4, 4],
  [2, 1],
]);

/** Options for {@link TpMatchFilesImportService.importMatchFiles}. */
export interface ImportMatchFilesOptions {
  /** Each imported competition's directory and tournament, by TP id. */
  competitionsByTpId: ReadonlyMap<
    number,
    {
      era: string;
      competition: string;
      tournament: Pick<TpTournament, 'playoffPlaces'>;
    }
  >;
  /** Each imported competition's database id, by TP id; only these are imported. */
  competitionIdsByTpId: ReadonlyMap<number, number>;
  /** Every parsed match, by its competition's TP id. */
  matchesByCompetitionTpId: ReadonlyMap<number, TpMatch[]>;
  /**
   * The TP ids of the competitions with a match file that is not valid JSON or
   * did not parse. Where that match belongs in the bracket is unknown, so no
   * playoff stage of its competition can be told.
   */
  incompleteCompetitionTpIds: ReadonlySet<number>;
  /**
   * Each UUID's old numeric id (TpIdShapeService's `legacyIdsByUuid`), built
   * once in main.ts, so the bracket names a team by one key across formats.
   */
  legacyIdsByUuid: ReadonlyMap<string, string>;
}

/** What importing every match file did, one result per stage. */
export interface MatchFilesImportOutcome {
  matchResult: ImportResult;
  participationResult: ImportResult;
  starPlayerHiresResult: ImportResult;
  eventsResult: ImportResult;
  outcomeResult: ImportResult;
  /** DB ids of every star player hired in an imported match, each once. */
  hiredStarPlayerIds: number[];
  /** The hired star players this run inserted. */
  insertedStarPlayerIds: number[];
}

/** The competition a directory's match files belong to. */
interface CompetitionOfFiles {
  tpId: number;
  bracket: TpBracketMatch[];
  playoffPlaces: number | undefined;
  stagesUncertain: boolean;
  matchIds: Set<string>;
}

interface Tally {
  imported: number;
  errors: ImportError[];
}

/** The result keys that each hold one stage's ImportResult. */
type Stage = Exclude<keyof TpMatchImportResult, 'hiredStarPlayers'>;

@Injectable()
export class TpMatchFilesImportService {
  constructor(
    @Inject(API_CLIENT) private readonly client: ApiClient,
    private readonly sourceReader: TpSourceReader,
    private readonly importRunner: ImportRunnerService,
    private readonly importResults: ImportResultService,
    private readonly ids: TpIdShapeService,
    private readonly recorder: UpsertRecorderService,
  ) {}

  /**
   * Imports every match file through `tpMatches.import`: its raw content, its
   * competition's TP id, that competition's whole bracket (every parsed
   * match's phase position, teams and winner), its number of playoff places
   * and whether its playoff match files are not all there (fewer than its
   * number of places calls for, or a match file did not parse), all of which
   * classifying a playoff match needs. The bracket names each team by its team key
   * (TpIdShapeService's `teamKey`), so a playoff whose semifinal names a team
   * by its numeric id and whose final names it by its UUID still traces the
   * semifinal winners into the final; the match file itself is sent as-is. The
   * server upserts the match, imports the star players its teams hired, links
   * its teams, imports its events and resolves its outcome. The hired star
   * players' ids are collected for the SPP and lasting-injury steps. Files are
   * streamed again rather than kept from the competitions scan, so only one raw
   * match is held at a time. A file under a competition that was not imported,
   * or that was unreadable or did not parse during the competitions scan, was
   * already reported there and is skipped.
   */
  async importMatchFiles(
    options: ImportMatchFilesOptions,
  ): Promise<MatchFilesImportOutcome> {
    const competitionsByDirectory = this.competitionsByDirectory(options);
    const tallies: Record<Stage, Tally> = {
      match: { imported: 0, errors: [] },
      participation: { imported: 0, errors: [] },
      starPlayerHires: { imported: 0, errors: [] },
      events: { imported: 0, errors: [] },
      outcome: { imported: 0, errors: [] },
    };
    const hiredStarPlayerIds = new Set<number>();
    const insertedStarPlayerIds = new Set<number>();

    try {
      for await (const file of this.sourceReader.filesOfType(
        'match',
        // Skipped silently: the competitions scan already reported a match
        // file that is not valid JSON.
        () => undefined,
      )) {
        const competition = competitionsByDirectory.get(
          `${file.era}::${file.competition}`,
        );
        const matchId = this.matchIdOf(file.content);
        if (
          competition === undefined ||
          matchId === undefined ||
          !competition.matchIds.has(matchId)
        ) {
          continue;
        }
        const outcome = await this.importRunner.recordUpsertResult({
          upsert: () =>
            this.client.tpMatches.import({
              match: file.content,
              bracket: competition.bracket,
              playoffPlaces: competition.playoffPlaces,
              stagesUncertain: competition.stagesUncertain,
              competitionTpId: competition.tpId,
            }),
          item: { match: matchId, competition: competition.tpId },
          errors: tallies.match.errors,
          buildErrorMessage: (err) =>
            `Failed to import match ${matchId}: ${err instanceof Error ? err.message : String(err)}`,
        });
        if (outcome !== undefined) {
          for (const stage of Object.keys(tallies) as Stage[]) {
            tallies[stage].imported += outcome[stage].imported;
            tallies[stage].errors.push(...outcome[stage].errors);
          }
          for (const { playerId, created } of outcome.hiredStarPlayers) {
            hiredStarPlayerIds.add(playerId);
            if (created) {
              insertedStarPlayerIds.add(playerId);
            }
          }
        }
      }
    } catch (error) {
      this.recorder.rethrowIfApiUnreachable(error);
      tallies.match.errors.push(
        this.importResults.error({
          item: { scan: 'match files' },
          message: `Could not complete the match file scan: ${error instanceof Error ? error.message : String(error)}`,
        }),
      );
    }

    return {
      matchResult: this.importResults.result(tallies.match),
      participationResult: this.importResults.result(tallies.participation),
      starPlayerHiresResult: this.importResults.result(tallies.starPlayerHires),
      eventsResult: this.importResults.result(tallies.events),
      outcomeResult: this.importResults.result(tallies.outcome),
      hiredStarPlayerIds: [...hiredStarPlayerIds],
      insertedStarPlayerIds: [...insertedStarPlayerIds],
    };
  }

  /** Each imported competition, keyed by its `${era}::${competition}` directory. */
  private competitionsByDirectory({
    competitionsByTpId,
    competitionIdsByTpId,
    matchesByCompetitionTpId,
    incompleteCompetitionTpIds,
    legacyIdsByUuid,
  }: ImportMatchFilesOptions): Map<string, CompetitionOfFiles> {
    const byDirectory = new Map<string, CompetitionOfFiles>();
    for (const [tpId, entry] of competitionsByTpId) {
      if (!competitionIdsByTpId.has(tpId)) {
        continue;
      }
      const matches = matchesByCompetitionTpId.get(tpId) ?? [];
      byDirectory.set(`${entry.era}::${entry.competition}`, {
        tpId,
        bracket: matches.map((match) => ({
          id: match.id,
          phaseOrder: match.phaseOrder,
          round: match.round,
          homeTeamTpId: this.ids.teamKey(match.homeTeamTpId, legacyIdsByUuid),
          awayTeamTpId: this.ids.teamKey(match.awayTeamTpId, legacyIdsByUuid),
          winner: match.winner,
        })),
        playoffPlaces: entry.tournament.playoffPlaces,
        stagesUncertain:
          incompleteCompetitionTpIds.has(tpId) ||
          this.lacksPlayoffMatches(matches, entry.tournament.playoffPlaces),
        matchIds: new Set(matches.map((match) => match.id)),
      });
    }
    return byDirectory;
  }

  /**
   * Whether `matches` holds fewer playoff matches (phase order other than 1)
   * than a whole bracket with that many places has. Playoff stages are told by
   * position, so a missing file would shift them.
   */
  private lacksPlayoffMatches(
    matches: readonly TpMatch[],
    playoffPlaces: number | undefined,
  ): boolean {
    const required =
      playoffPlaces === undefined
        ? undefined
        : PLAYOFF_MATCHES_BY_PLACES.get(playoffPlaces);
    if (required === undefined) {
      return false;
    }
    const playoffIds = new Set(
      matches.filter((m) => m.phaseOrder !== 1).map((m) => m.id),
    );
    return playoffIds.size < required;
  }

  /**
   * A raw match file's TP match id, normalised as the parser does; undefined
   * when absent.
   */
  private matchIdOf(content: unknown): string | undefined {
    if (
      typeof content !== 'object' ||
      content === null ||
      !('matchId' in content)
    ) {
      return undefined;
    }
    const raw = content.matchId;
    return typeof raw === 'number' || (typeof raw === 'string' && raw !== '')
      ? this.ids.normalize(raw)
      : undefined;
  }
}

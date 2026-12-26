import type {
  UpsertMatchEvent,
  UpsertTeam,
} from '@blood-bowl-tracker/api-contract';
import type {
  BatchBuffer,
  ImportError,
  ImportResult,
} from '@blood-bowl-tracker/import';
import {
  ImportResultService,
  MatchEventsImportService,
  TeamsImportService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

import type { BblUpsertCompetition } from '../competitions/bbl-competitions-import.service';
import { BblMatchListReaderService } from '../matches/bbl-match-list-reader.service';
import type { BblMatchEvents } from '../matches/match-events-page-parser';
import { MatchMergeService } from '../matches/match-merge.service';
import { UpsertFieldNarrowingService } from '../shared/upsert-field-narrowing.service';
import { BblMatchEventsReaderService } from './bbl-match-events-reader.service';
import type { CombinedOccurrences } from './match-event-correlation.service';
import {
  ACTION_CATEGORY,
  CONSEQUENCE_CATEGORY,
  MatchEventCorrelationService,
} from './match-event-correlation.service';

/**
 * One death an emitted event recorded: the victim (its consequence side)
 * and whoever caused it (its acting side), undefined when the death was not
 * correlated with an action or a side named no player. The bounties step
 * reads these to tell whether a match proves who killed a bountied player.
 */
export interface BblMatchDeath {
  victimPid: string | undefined;
  causerPid: string | undefined;
  causerTeamCode: string | undefined;
}

interface EmitEventsOptions {
  combined: CombinedOccurrences;
  matchId: number;
  externalSystemId: number;
  teamEraIdByCode: Map<string, number>;
  playerIdsByPid: Map<string, number>;
  errors: ImportError[];
  batch: BatchBuffer<UpsertMatchEvent>;
  deathsByMatchId: Map<number, BblMatchDeath[]>;
}

interface ImportMatchEventsOptions {
  competitionsByBblId: Map<string, BblUpsertCompetition>;
  teamsByCode: Map<string, UpsertTeam>;
  matchIdsByBblId: Map<string, number>;
  playerIdsByPid: Map<string, number>;
}

interface ResolveTeamEraIdOptions {
  code: string;
  competition: BblUpsertCompetition;
  teamsByCode: Map<string, UpsertTeam>;
  teamEraIdByCode: Map<string, number | undefined>;
  errors: ImportError[];
}

interface ResolvePlayerIdOptions {
  pid: string | undefined;
  matchBblId: string;
  playerIdsByPid: Map<string, number>;
  errors: ImportError[];
}

@Injectable()
export class BblMatchEventsImportService {
  constructor(
    private readonly matchListReader: BblMatchListReaderService,
    private readonly matchEventsReader: BblMatchEventsReaderService,
    private readonly teamsImport: TeamsImportService,
    private readonly matchEventsImport: MatchEventsImportService,
    private readonly matchMerge: MatchMergeService,
    private readonly matchEventCorrelation: MatchEventCorrelationService,
    private readonly importResults: ImportResultService,
    private readonly upsertFieldNarrowing: UpsertFieldNarrowingService,
    private readonly recorder: UpsertRecorderService,
  ) {}

  /**
   * Import every match's events for every competition. For each completed match
   * (from the shared match-list reader) whose id was imported, this reads the
   * match's raw occurrences (from the shared events reader), resolves its
   * team codes (two for a normal match, four for a merged pair) to their
   * team-era ids under the competition's era, correlates casualty actions
   * with Sustained-Injury consequences (see {@link MatchEventCorrelationService.correlateEvents}),
   * synthesizes a stable external id per event side
   * (`<matchBblId>-<teamCode>-<category>-<occurrenceIndex>` under the BBL
   * external system — one for a one-sided event, two for a merged event that
   * has both an action and a consequence), resolves each player pid to its DB
   * id, and upserts the
   * event. A match with no imported id, or whose team codes do not all
   * resolve to a team era, is recorded as an error and skipped without
   * affecting the rest. A pid with no imported id yields no player
   * (recorded as a warning) but the event is still emitted, since the
   * external id does not depend on the player. Also returns every death it
   * emitted, keyed by database match id, for the bounties step. Idempotent.
   */
  async importMatchEvents({
    competitionsByBblId,
    teamsByCode,
    matchIdsByBblId,
    playerIdsByPid,
  }: ImportMatchEventsOptions): Promise<{
    result: ImportResult;
    deathsByMatchId: Map<number, BblMatchDeath[]>;
  }> {
    let imported = 0;
    const errors: ImportError[] = [];
    const deathsByMatchId = new Map<number, BblMatchDeath[]>();

    const matchesByCompetitionId =
      await this.matchListReader.getMatchesByCompetitionId(errors);
    const eventsByBblId =
      await this.matchEventsReader.getMatchEventsByBblId(errors);
    const merges = await this.matchMerge.resolve(errors);

    // One buffer for the whole phase, not one per match: an event only needs
    // its own matchId resolved before it can be sent, which the per-match
    // loop already guarantees, so chunks may safely span matches.
    const batch = this.matchEventsImport.createBatch(errors);

    try {
      for (const [competitionBblId, competition] of competitionsByBblId) {
        const matches = matchesByCompetitionId.get(competitionBblId) ?? [];
        const externalSystemId = competition.externalIds[0].externalSystemId;
        // Team-era ids only depend on the competition's era, so memoize per
        // competition to avoid re-upserting a team shared across its matches.
        const teamEraIdCache = new Map<string, number | undefined>();

        for (const match of matches) {
          try {
            const matchId = matchIdsByBblId.get(match.bblId);
            if (matchId === undefined) {
              errors.push(
                this.importResults.error({
                  item: { competition: competition.name, match: match.bblId },
                  message: `Skipping match events for match "${match.bblId}" in competition "${competition.name}": it has no imported match id.`,
                }),
              );
              continue;
            }

            // A secondary pair member's occurrences are folded into its primary's
            // combined pass, so skip it here.
            if (merges.isSecondary(match.bblId)) {
              continue;
            }

            const ownEvents = eventsByBblId.get(match.bblId);
            const partnerBblId = merges.partnerBblId(match.bblId);
            const partnerEvents =
              partnerBblId !== undefined
                ? eventsByBblId.get(partnerBblId)
                : undefined;
            const sources = [ownEvents, partnerEvents].filter(
              (e): e is BblMatchEvents => e !== undefined,
            );
            if (sources.length === 0) {
              continue;
            }
            for (const source of sources) {
              this.reportAnnotationErrors(source, errors);
            }
            const combined = this.matchEventCorrelation.combineOccurrences(
              ...sources,
            );

            const teamEraIdByCode = new Map<string, number>();
            let unresolvedTeam = false;
            for (const code of combined.teamCodes) {
              const teamEraId = await this.resolveTeamEraId({
                code,
                competition,
                teamsByCode,
                teamEraIdByCode: teamEraIdCache,
                errors,
              });
              if (teamEraId === undefined) {
                unresolvedTeam = true;
              } else {
                teamEraIdByCode.set(code, teamEraId);
              }
            }
            if (unresolvedTeam) {
              errors.push(
                this.importResults.error({
                  item: { competition: competition.name, match: match.bblId },
                  message: `Skipping match events for match "${match.bblId}" in competition "${competition.name}": could not resolve all team eras.`,
                }),
              );
              continue;
            }

            imported += await this.emitEvents({
              combined,
              matchId,
              externalSystemId,
              teamEraIdByCode,
              playerIdsByPid,
              errors,
              batch,
              deathsByMatchId,
            });
          } catch (error) {
            this.recorder.rethrowIfApiUnreachable(error);
            errors.push(
              this.importResults.error({
                item: { competition: competition.name, match: match.bblId },
                message: `Failed to import events for match "${match.bblId}": ${
                  error instanceof Error ? error.message : String(error)
                }`,
              }),
            );
          }
        }
      }
    } finally {
      imported += await this.matchEventsImport.flushBatch(batch);
    }

    return {
      result: this.importResults.result({ imported, errors }),
      deathsByMatchId,
    };
  }

  /**
   * Correlate and buffer every event for one match (or merged pair),
   * synthesizing one external id per side present on the event (action side
   * first, then consequence side) with per-(team, category) occurrence indices
   * drawn from one shared counter map, under each occurrence's own source
   * match bblId. Each event is fed to the caller's shared batch via
   * {@link MatchEventsImportService.addToBatch}. Returns the number of events
   * imported by any chunk that filled up and was sent *during* this call; the
   * caller's trailing `flushBatch` accounts for the rest.
   */
  private async emitEvents(options: EmitEventsOptions): Promise<number> {
    const {
      combined,
      matchId,
      externalSystemId,
      teamEraIdByCode,
      playerIdsByPid,
      errors,
      batch,
      deathsByMatchId,
    } = options;
    const occurrenceCounters = new Map<string, number>();
    let imported = 0;

    for (const event of this.matchEventCorrelation.correlateEvents(combined)) {
      // Each side present on the event contributes its own external id from
      // the same shared per-(team, category) counter, so a merged event
      // records both occurrence identities and a one-sided event
      // records one. Every emitted event has at least one side.
      const sides: {
        teamCode: string;
        sourceBblId: string;
        category: string;
      }[] = [];
      if (event.actionType !== undefined) {
        sides.push({
          teamCode: event.actingTeamCode as string,
          sourceBblId: event.actingSourceBblId as string,
          category: ACTION_CATEGORY[event.actionType],
        });
      }
      if (event.consequenceType !== undefined) {
        sides.push({
          teamCode: event.consequenceTeamCode as string,
          sourceBblId: event.consequenceSourceBblId as string,
          category: CONSEQUENCE_CATEGORY[event.consequenceType],
        });
      }
      const firstSide = sides.at(0);
      if (firstSide === undefined) {
        throw new Error('An event has neither an action nor a consequence.');
      }
      const { sourceBblId } = firstSide;

      const externalIds = sides.map((side) => {
        const counterKey = `${side.teamCode}-${side.category}`;
        const occurrenceIndex = occurrenceCounters.get(counterKey) ?? 0;
        occurrenceCounters.set(counterKey, occurrenceIndex + 1);
        return {
          externalSystemId,
          externalId: `${side.sourceBblId}-${side.teamCode}-${side.category}-${occurrenceIndex}`,
        };
      });

      const data: UpsertMatchEvent = {
        matchId,
        externalIds,
        // BBL reports no Star Player Points of its own, so every event asks
        // the server to resolve one from the standardised award table. The
        // flag is unconditional on purpose: the server owns the list of
        // SPP-earning action types and leaves spp_value null for the rest,
        // so the importer holds no duplicate copy of that rules knowledge.
        computeSppValue: true,
      };
      if (event.actionType !== undefined) {
        data.actionType = event.actionType;
      }
      if (event.consequenceType !== undefined) {
        data.consequenceType = event.consequenceType;
      }
      if (event.journeymenCount !== undefined) {
        data.journeymenCount = event.journeymenCount;
      }
      if (event.actingUnidentifiedKind !== undefined) {
        data.actingUnidentifiedKind = event.actingUnidentifiedKind;
      }
      if (event.consequenceUnidentifiedKind !== undefined) {
        data.consequenceUnidentifiedKind = event.consequenceUnidentifiedKind;
      }
      if (event.consequenceAvoidedBy !== undefined) {
        data.consequenceAvoidedBy = event.consequenceAvoidedBy;
      }
      if (event.consequenceAvoidedSeverity !== undefined) {
        data.consequenceAvoidedSeverity = event.consequenceAvoidedSeverity;
      }
      if (event.actingTeamCode !== undefined) {
        data.actingTeamEraId = teamEraIdByCode.get(event.actingTeamCode);
      }
      if (event.consequenceTeamCode !== undefined) {
        data.consequenceTeamEraId = teamEraIdByCode.get(
          event.consequenceTeamCode,
        );
      }
      const actingPlayerId = this.resolvePlayerId({
        pid: event.actingPid,
        matchBblId: event.actingSourceBblId ?? sourceBblId,
        playerIdsByPid,
        errors,
      });
      if (actingPlayerId !== undefined) {
        data.actingPlayerId = actingPlayerId;
      }
      const consequencePlayerId = this.resolvePlayerId({
        pid: event.consequencePid,
        matchBblId: event.consequenceSourceBblId ?? sourceBblId,
        playerIdsByPid,
        errors,
      });
      if (consequencePlayerId !== undefined) {
        data.consequencePlayerId = consequencePlayerId;
      }

      if (event.consequenceType === 'death') {
        const deaths = deathsByMatchId.get(matchId) ?? [];
        deaths.push({
          victimPid: event.consequencePid,
          causerPid: event.actingPid,
          causerTeamCode: event.actingTeamCode,
        });
        deathsByMatchId.set(matchId, deaths);
      }
      imported += await this.matchEventsImport.addToBatch(batch, data);
    }

    return imported;
  }

  /**
   * Resolve a team code to its team-era id under the competition's era,
   * upserting the team so the era is materialized. Memoized per competition via
   * `teamEraIdByCode`. An unknown code or a team that does not resolve to the
   * competition's era is recorded as an error and cached as `undefined`.
   */
  private async resolveTeamEraId({
    code,
    competition,
    teamsByCode,
    teamEraIdByCode,
    errors,
  }: ResolveTeamEraIdOptions): Promise<number | undefined> {
    if (teamEraIdByCode.has(code)) {
      return teamEraIdByCode.get(code);
    }

    const team = teamsByCode.get(code);
    if (!team) {
      errors.push(
        this.importResults.error({
          item: { competition: competition.name, team: code },
          message: `Could not resolve team id "${code}" to an imported team while importing events for competition "${competition.name}".`,
        }),
      );
      teamEraIdByCode.set(code, undefined);
      return undefined;
    }

    const upsertedTeam = await this.teamsImport.upsert(
      {
        ...team,
        eras: [this.upsertFieldNarrowing.resolveDefiniteEraId(competition)],
      },
      errors,
    );
    const teamEra = upsertedTeam?.eras.find(
      (e) => e.eraId === competition.eraId,
    );
    teamEraIdByCode.set(code, teamEra?.id);
    return teamEra?.id;
  }

  /**
   * Resolve a player pid to its imported DB id. An absent pid (an anonymous
   * occurrence) yields `undefined` silently; a pid with no imported id
   * yields `undefined` and records a warning, since the event is still
   * emitted without that player.
   */
  private resolvePlayerId({
    pid,
    matchBblId,
    playerIdsByPid,
    errors,
  }: ResolvePlayerIdOptions): number | undefined {
    if (pid === undefined) {
      return undefined;
    }
    const id = playerIdsByPid.get(pid);
    if (id === undefined) {
      errors.push(
        this.importResults.warning({
          item: { match: matchBblId, pid },
          message: `Player pid "${pid}" in match "${matchBblId}" has no imported id; emitting the event without a player, so any stored one is kept.`,
        }),
      );
      return undefined;
    }
    return id;
  }

  /**
   * Surface the parser's per-cell annotation reports as non-fatal import
   * errors. The parser deliberately has no error channel of its own — an
   * unexpected annotation must never abort a page — so the reports ride along
   * on the parse result and are folded in here as data errors, since the
   * occurrence they would have produced is missing.
   */
  private reportAnnotationErrors(
    source: BblMatchEvents,
    errors: ImportError[],
  ): void {
    for (const annotation of source.annotationErrors ?? []) {
      const reason =
        annotation.reason === 'misplaced'
          ? 'the annotation cannot apply to this kind of row'
          : 'the text is not a known annotation';
      errors.push(
        this.importResults.error({
          item: { match: source.bblId, row: annotation.label },
          message: `Unusable cell annotation "${annotation.text}" in the ${annotation.side} cell of row "${annotation.label}" of match "${source.bblId}": ${reason}; no occurrence was emitted for it.`,
        }),
      );
    }
  }
}

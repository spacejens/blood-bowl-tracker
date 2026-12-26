import type { ImportError } from '@blood-bowl-tracker/api-contract';
import {
  CompetitionsService,
  TeamsService,
} from '@blood-bowl-tracker/game-data';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { Injectable } from '@nestjs/common';

import type { UpsertedTpCompetition } from './tp-competition-upsert.service';

/** Options for {@link TpCompetitionParticipantsService.linkParticipants}. */
export interface LinkTpParticipantsOptions {
  competition: UpsertedTpCompetition;
  /** TP roster ids of every team registered to the competition. */
  participantRosterIds: string[];
  errors: ImportError[];
}

@Injectable()
export class TpCompetitionParticipantsService {
  constructor(
    private readonly teams: TeamsService,
    private readonly competitions: CompetitionsService,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
  ) {}

  /**
   * Resolves each registered roster to its team era in the competition's
   * era, then links every resolved team era to the competition
   * (`competition_teams`). This is the same add-only sync a match import's
   * participation step uses, so re-importing is harmless and a team a match
   * already linked stays linked. A roster whose team is not imported, or has
   * no team era in the competition's era, records one error and is skipped.
   * The rest are still linked, each team era once even when several roster
   * ids resolve to it. Resolves each linked roster id to its team
   * era id, or undefined when the link write itself failed (one error
   * recorded).
   */
  async linkParticipants({
    competition,
    participantRosterIds,
    errors,
  }: LinkTpParticipantsOptions): Promise<Map<string, number> | undefined> {
    const teamEraIdsByRosterId = new Map<string, number>();
    const rosterIds = [...new Set(participantRosterIds)];
    if (rosterIds.length === 0) {
      return teamEraIdsByRosterId;
    }
    const refs = await this.teams.resolveBatch(
      rosterIds.map((rosterId) => ({
        externalSystemId: competition.tpSystemId,
        externalId: rosterId,
      })),
    );
    for (const [index, rosterId] of rosterIds.entries()) {
      const ref = refs.at(index);
      const teamEraId = ref?.found
        ? await this.teams.findTeamEraId(ref.id, competition.eraId)
        : undefined;
      if (teamEraId === undefined) {
        errors.push(
          this.importResults.error({
            item: {
              competition: competition.competitionTpId,
              roster: rosterId,
            },
            message: `Skipping roster ${rosterId} in competition ${competition.competitionTpId}: its team is not imported, or has no team era in the competition's era.`,
          }),
        );
        continue;
      }
      teamEraIdsByRosterId.set(rosterId, teamEraId);
    }
    if (teamEraIdsByRosterId.size === 0) {
      return teamEraIdsByRosterId;
    }

    // A team registered under both its numeric id and its UUID resolves to
    // one team era from each, which must be linked only once.
    const teamEraIds = [...new Set(teamEraIdsByRosterId.values())];
    const linked = await this.recorder.record({
      run: () =>
        this.competitions.upsert({
          externalIds: [
            {
              externalSystemId: competition.tpSystemId,
              externalId: String(competition.competitionTpId),
            },
          ],
          teamEraIds,
        }),
      item: { competition: competition.competitionTpId, teamEraIds },
      errors,
      buildErrorMessage: (error) =>
        `Failed to add the registered teams to competition ${competition.competitionTpId}: ${this.recorder.messageOf(error)}`,
    });
    return linked === undefined ? undefined : teamEraIdsByRosterId;
  }
}

import type { TpCompetitionAward } from '@blood-bowl-tracker/api-contract';
import { TeamsService } from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';

import type { UpsertedTpCompetition } from './tp-competition-upsert.service';

/** Options for {@link TpAwardTeamEraService.teamEraIdFor}. */
export interface AwardTeamEraOptions {
  award: TpCompetitionAward;
  competition: UpsertedTpCompetition;
  /** Each linked participant's team era id, by TP roster id. */
  teamEraIdsByRosterId: ReadonlyMap<string, number>;
}

/**
 * The linked participant an award goes to. The award's roster id, then its
 * fallback id, are looked up among the participants by the ids they were
 * linked under. Failing that — a team linked under its UUID, named by the
 * award only by its old numeric id — each id is resolved to a team through
 * its TP external ids, and that team's era in the competition's era is
 * accepted only when it is a linked participant.
 */
@Injectable()
export class TpAwardTeamEraService {
  constructor(private readonly teams: TeamsService) {}

  async teamEraIdFor({
    award,
    competition,
    teamEraIdsByRosterId,
  }: AwardTeamEraOptions): Promise<number | undefined> {
    const candidates = [award.rosterId, award.fallbackRosterId].filter(
      (id): id is string => id !== undefined,
    );
    for (const id of candidates) {
      const linked = teamEraIdsByRosterId.get(id);
      if (linked !== undefined) {
        return linked;
      }
    }
    const participants = new Set(teamEraIdsByRosterId.values());
    for (const id of candidates) {
      const team = await this.teams.resolve({
        externalSystemId: competition.tpSystemId,
        externalId: id,
      });
      if (!team.found) {
        continue;
      }
      const teamEraId = await this.teams.findTeamEraId(
        team.id,
        competition.eraId,
      );
      if (teamEraId !== undefined && participants.has(teamEraId)) {
        return teamEraId;
      }
    }
    return undefined;
  }
}

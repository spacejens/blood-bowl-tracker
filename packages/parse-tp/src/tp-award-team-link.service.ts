import type { TpCompetitionAward } from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';

import type { TpParsedAward } from './awards-parser.service';
import type { TpInscriptionTeam } from './inscriptions-parser.service';

/** Options for {@link TpAwardTeamLinkService.link}. */
export interface LinkAwardTeamsOptions {
  awards: readonly TpParsedAward[];
  /** The competition's inscriptions, from its inscriptions file(s). */
  inscriptionTeams: readonly TpInscriptionTeam[];
}

/**
 * Names each award's team by its current TP roster id. Newer awards carry
 * their inscription's id but still the team's old numeric roster id; the
 * inscription (from the inscriptions file) names the team's current id.
 * The replaced id is kept as `fallbackRosterId` unless one is already
 * known. An award with no inscription id, or one not listed, is kept as
 * parsed. Pure and dependency-free.
 */
@Injectable()
export class TpAwardTeamLinkService {
  link({
    awards,
    inscriptionTeams,
  }: LinkAwardTeamsOptions): TpCompetitionAward[] {
    const teamByInscription = new Map<number, string>();
    for (const { inscriptionId, rosterId } of inscriptionTeams) {
      if (inscriptionId !== undefined) {
        teamByInscription.set(inscriptionId, rosterId);
      }
    }
    return awards.map(({ inscriptionId, ...award }) => {
      const linked =
        inscriptionId === undefined
          ? undefined
          : teamByInscription.get(inscriptionId);
      if (linked === undefined || linked === award.rosterId) {
        return award;
      }
      return {
        ...award,
        rosterId: linked,
        fallbackRosterId: award.fallbackRosterId ?? award.rosterId,
      };
    });
  }
}

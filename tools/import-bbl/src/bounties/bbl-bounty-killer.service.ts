import { Injectable } from '@nestjs/common';

import type { BblMatchDeath } from '../match-events/bbl-match-events-import.service';

/** What a claimed bounty's match recorded, and who the bounty went to. */
export interface BblKillerEvidence {
  deaths: readonly BblMatchDeath[];
  victimPid: string;
  collectingTeamCode: string;
}

/**
 * Decides whether a match's imported events prove who killed a bountied
 * player. BBL's bounty page names only the collecting team, so a killer is
 * named only when nothing else is possible: the match records exactly one
 * death of the victim, that death names its causer, and the causer played
 * for the collecting team.
 */
@Injectable()
export class BblBountyKillerService {
  provenKillerPid(evidence: BblKillerEvidence): string | undefined {
    const victimDeaths = evidence.deaths.filter(
      (death) => death.victimPid === evidence.victimPid,
    );
    if (victimDeaths.length !== 1) {
      return undefined;
    }
    const [death] = victimDeaths;
    if (
      death.causerPid === undefined ||
      death.causerTeamCode !== evidence.collectingTeamCode
    ) {
      return undefined;
    }
    return death.causerPid;
  }
}

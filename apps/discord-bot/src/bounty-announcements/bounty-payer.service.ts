import { Injectable } from '@nestjs/common';

import { TEAM_BUTTON_CUSTOM_ID_PREFIX } from '../deepdive/button-custom-ids';
import type { EntityComponentEntry } from '../entity-components.service';

const UNKNOWN_PAYER = 'a mysterious stranger';

/**
 * How bounty messages, confirmations and suggestions name who put a bounty
 * up. Some imported bounties have no known paying team; every place that
 * names a payer asks here, so they all word that case alike.
 *
 * Pure and dependency-free, so specs pass it real.
 */
@Injectable()
export class BountyPayerService {
  /** The paying team's name, or "a mysterious stranger" when unknown. */
  name(payingTeamName: string | null): string {
    return payingTeamName ?? UNKNOWN_PAYER;
  }

  /**
   * The deepdive button for the team paying a bounty, or undefined when the
   * payer is unknown and there is no team to open.
   */
  teamButton(bounty: {
    payingTeamId: number | null;
    payingTeamName: string | null;
  }): EntityComponentEntry | undefined {
    if (bounty.payingTeamId === null || bounty.payingTeamName === null) {
      return undefined;
    }
    return {
      customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
      entityId: String(bounty.payingTeamId),
      label: bounty.payingTeamName,
    };
  }
}

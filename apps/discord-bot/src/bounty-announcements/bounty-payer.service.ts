import { Injectable } from '@nestjs/common';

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
}

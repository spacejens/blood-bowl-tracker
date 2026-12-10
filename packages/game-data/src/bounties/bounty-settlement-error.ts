import { GameDataError } from '../shared/game-data-error';

/**
 * A bounty upsert whose settlement fields do not fit its outcome: a settled
 * bounty without a settlement time, an active one with one, a claimed one
 * without a claiming team era, claiming ids on a bounty that was not
 * claimed, or settlement fields supplied without the outcome they belong to.
 * Payload feedback for the caller, so the API reports it as BAD_REQUEST.
 */
export class BountySettlementError extends GameDataError {}

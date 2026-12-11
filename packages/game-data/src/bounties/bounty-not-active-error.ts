import { GameDataError } from '../shared/game-data-error';

/**
 * An admin operation that changes a bounty's details or removes it named a
 * bounty that is already settled (claimed, escaped or removed). Only an
 * active bounty can be changed that way.
 */
export class BountyNotActiveError extends GameDataError {}

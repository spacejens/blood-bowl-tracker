import type { oc } from '@orpc/contract';

/**
 * The type oRPC gives a contract or handler that declares no errors, no
 * metadata or no context. Read off oRPC's own starting builder, so it follows
 * whatever oRPC uses.
 */
export type NothingDeclared = (typeof oc)['~orpc']['errorMap'];

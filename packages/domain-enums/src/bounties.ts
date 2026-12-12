/**
 * Where a bounty stands. A bounty is gold one team puts up for killing a
 * named player of another team.
 *
 * - `active` — still open: nobody has claimed it and the player can still
 *   be killed.
 * - `claimed` — the player was killed, and the bounty went to the team (and,
 *   when known, the player and match) that killed them.
 * - `killed` — the player died, but which team killed them is not known yet;
 *   settled, with no claimant. A later kill record turns it into `claimed`.
 * - `escaped_retired` — the player retired before anyone claimed it.
 * - `escaped_era_ended` — the player's era ended with the bounty unclaimed.
 * - `removed` — recorded by mistake and taken back by a league admin; not a
 *   claim and not an escape. The row is kept because bounties are
 *   history-tracked, never deleted.
 *
 * Every value but `active` is a settled outcome, which is why a bounty
 * carries a settlement time exactly when it is not `active` (see
 * `bounties.ts` in packages/db).
 */
export const BOUNTY_OUTCOMES = [
  'active',
  'claimed',
  'killed',
  'escaped_retired',
  'escaped_era_ended',
  'removed',
] as const;

export type BountyOutcome = (typeof BOUNTY_OUTCOMES)[number];

/** The outcomes the bounty settlement subscriber writes and announces. */
export const SETTLED_BOUNTY_OUTCOMES = [
  'claimed',
  'killed',
  'escaped_retired',
  'escaped_era_ended',
] as const satisfies readonly BountyOutcome[];

export type SettledBountyOutcome = (typeof SETTLED_BOUNTY_OUTCOMES)[number];

/**
 * Where a bounty stands. A bounty is gold one team puts up for killing a
 * named player of another team.
 *
 * - `active` — still open: nobody has claimed it and the player can still
 *   be killed.
 * - `claimed` — the player was killed, and the bounty went to the team (and,
 *   when known, the player and match) that killed them.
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
  'escaped_retired',
  'escaped_era_ended',
  'removed',
] as const;

export type BountyOutcome = (typeof BOUNTY_OUTCOMES)[number];

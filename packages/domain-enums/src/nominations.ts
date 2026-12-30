/**
 * How far a competition has come in choosing its nominated trophy's winner.
 * A competition with no stage never opened for nominations.
 *
 * - `open`: nominations are allowed and the season is still being played.
 * - `grace`: the deciding matches are played; nominations are still allowed
 *   until the grace period ends.
 * - `voting`: nominations are closed and coaches vote.
 * - `revote`: the vote tied and is being held again among the tied players.
 * - `awarded`: the trophy has been given out.
 * - `unawarded`: voting is over and nothing was given out.
 */
export const NOMINATION_STAGES = [
  'open',
  'grace',
  'voting',
  'revote',
  'awarded',
  'unawarded',
] as const;

export type NominationStage = (typeof NOMINATION_STAGES)[number];

/** The rounds of voting, each named after the stage it is held in. */
export const NOMINATION_VOTE_ROUNDS = [
  'voting',
  'revote',
] as const satisfies readonly NominationStage[];

export type NominationVoteRound = (typeof NOMINATION_VOTE_ROUNDS)[number];

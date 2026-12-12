import { BOUNTY_OUTCOMES } from '@blood-bowl-tracker/domain-enums';
import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  serial,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core';

import { historyTrackedTable } from '../history';
import { matches } from './matches';
import { gameData } from './pg-schema';
import { players } from './players';
import { teamEras } from './team-eras';

/**
 * See `BOUNTY_OUTCOMES` in `@blood-bowl-tracker/domain-enums` for what each
 * value means.
 */
export const bountyOutcomeEnum = gameData.enum(
  'bounty_outcome',
  BOUNTY_OUTCOMES,
);

/**
 * Gold one team era puts up for killing one player. A player can carry any
 * number of bounties, from the same payer or different ones, so there is no
 * unique constraint on player and payer; an importer finds its own rows again
 * through `bounties_external_ids`.
 *
 * The paying team era is null when it is not known who put the bounty up:
 * some imported bounties name only an amount. A bounty an admin records
 * always names its payer.
 *
 * `amount` is a plain number of gold coins, so a later model of team gold is
 * not blocked by a money type chosen now.
 *
 * The settlement columns follow the outcome, enforced by the checks below:
 * `settled_at` is set exactly when the bounty is no longer `active`, and the
 * three claiming columns are set only on a `claimed` bounty, which always
 * names the claiming team era. The claiming player and match stay optional:
 * the killer may be unknown, and a death can be learnt before its match is
 * imported.
 *
 * `announcement_message_id` is the Discord message in the bounties channel
 * that announces the player's bounties; every active bounty on one player
 * shares it. The channel comes from bot configuration and is not stored.
 * `settlement_message_id` is the Discord message in the bounties channel
 * announcing how the bounty was settled; bounties settled together share it.
 */
const bountiesTable = historyTrackedTable({
  schema: gameData,
  name: 'bounties',
  columns: {
    id: serial('id').primaryKey(),
    playerId: integer('player_id')
      .references(() => players.id)
      .notNull(),
    payingTeamEraId: integer('paying_team_era_id').references(
      () => teamEras.id,
    ),
    amount: integer('amount').notNull(),
    reason: text('reason').notNull(),
    outcome: bountyOutcomeEnum('outcome').notNull().default('active'),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    claimingTeamEraId: integer('claiming_team_era_id').references(
      () => teamEras.id,
    ),
    claimingPlayerId: integer('claiming_player_id').references(
      () => players.id,
    ),
    claimingMatchId: integer('claiming_match_id').references(() => matches.id),
    announcementMessageId: varchar('announcement_message_id', { length: 32 }),
    settlementMessageId: varchar('settlement_message_id', { length: 32 }),
  },
  extraConfig: (t) => ({
    amountPositive: check('bounties_amount_positive', sql`${t.amount} > 0`),
    settledAtIffSettled: check(
      'bounties_settled_at_iff_settled',
      sql`(${t.outcome} = 'active' AND ${t.settledAt} IS NULL) OR (${t.outcome} <> 'active' AND ${t.settledAt} IS NOT NULL)`,
    ),
    claimingOnlyWhenClaimed: check(
      'bounties_claiming_only_when_claimed',
      sql`${t.outcome} = 'claimed' OR (${t.claimingTeamEraId} IS NULL AND ${t.claimingPlayerId} IS NULL AND ${t.claimingMatchId} IS NULL)`,
    ),
    claimedHasTeam: check(
      'bounties_claimed_has_team',
      sql`${t.outcome} <> 'claimed' OR ${t.claimingTeamEraId} IS NOT NULL`,
    ),
  }),
});

export const bounties = bountiesTable.table;
export const bountiesHistory = bountiesTable.historyTable;

export type Bounty = typeof bounties.$inferSelect;
export type NewBounty = typeof bounties.$inferInsert;

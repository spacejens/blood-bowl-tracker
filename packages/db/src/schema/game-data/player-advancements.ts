import {
  PLAYER_CHARACTERISTICS,
  PLAYER_SKILL_SOURCES,
} from '@blood-bowl-tracker/domain-enums';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  serial,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

import { historyTrackedTable } from '../history';
import { gameData } from './pg-schema';
import { players } from './players';
import { skills } from './skills';

/**
 * See `PLAYER_SKILL_SOURCES` in `@blood-bowl-tracker/domain-enums` for what
 * each source means and why one unified table carries starting and gained
 * skills alike.
 */
export const playerAdvancementSourceEnum = gameData.enum(
  'player_advancement_source',
  PLAYER_SKILL_SOURCES,
);

export const playerCharacteristicEnum = gameData.enum(
  'player_characteristic',
  PLAYER_CHARACTERISTICS,
);

/**
 * Every advancement-relevant row one player has, starting skills included,
 * tagged with how they came by it.
 *
 * Anchored directly to `players.id` rather than the player's position: a
 * player's skill set diverges from their position's at the first
 * advancement, and a star player hired by several teams is a separate
 * `players` row per hire.
 *
 * `attributeValue` carries a skill variant that is not part of the skill's
 * own identity — e.g. Hatred's target race, or Loner's roll number. BB2025's
 * Hatred can be picked more than once by the same player, each time against
 * a different target, so it participates in the unique constraint below.
 *
 * `advancementOrder` is one numbering shared by skills and characteristic
 * increases, null meaning unknown. It is a presentation-order proxy (TP's
 * array position) unless `orderConfirmed` says it is the real sequence: only
 * confirmed entries are pinned by the cost model, and an unconfirmed order
 * never overwrites a confirmed one. A `starting` row leaves it null; a free
 * extra may carry its source's number, outside the paid numbering and never
 * confirmed.
 *
 * A characteristic row (source `characteristic`) names a `characteristic` and
 * carries no skill or variant and is never a free extra. `removed` flags a
 * characteristic row the source no longer reports, or a recruited
 * journeyman's starting Loner, because tracked rows cannot be deleted; every
 * reader filters it out. A skill row the sync omits is left in place.
 *
 * `isFreeExtra` marks a gained skill the player has without having spent SPP
 * on it and that is not one of their advancements, so it costs nothing and
 * does not raise the price of later advancements. It is independent of
 * `source`, which stays as the source system reported. `PlayerSkillsService`
 * decides when it is set and cleared; see docs/game-concepts/skills/index.md
 * "Player skills" for which skills are free extras.
 *
 * A gained row is not validated against the skill's `skill_rules_sets`
 * category: house rules and competition quirks can produce combinations
 * that look impossible, so imported data is trusted.
 */
const playerAdvancementsTable = historyTrackedTable({
  schema: gameData,
  name: 'player_advancements',
  columns: {
    id: serial('id').primaryKey(),
    playerId: integer('player_id')
      .references(() => players.id)
      .notNull(),
    skillId: integer('skill_id').references(() => skills.id),
    characteristic: playerCharacteristicEnum('characteristic'),
    source: playerAdvancementSourceEnum('source').notNull(),
    attributeValue: text('attribute_value'),
    advancementOrder: integer('advancement_order'),
    orderConfirmed: boolean('order_confirmed').notNull().default(false),
    isFreeExtra: boolean('is_free_extra').notNull().default(false),
    removed: boolean('removed').notNull().default(false),
  },
  extraConfig: (t) => ({
    // Most reads and writes pick one player's rows (a journeyman's Loner
    // retirement runs on every player write of an import), so the player id
    // gets its own index rather than relying on the partial unique indexes
    // below, which leave characteristic rows out.
    playerIdIndex: index('player_advancements_player_id_index').on(t.playerId),
    // Two partial indexes instead of one UNIQUE NULLS NOT DISTINCT: a player
    // can raise the same characteristic more than once, and those rows all
    // have a null skill and variant, so uniqueness covers skill rows only.
    // Splitting on the variant keeps two no-variant rows of one skill equal,
    // which plain NULL semantics would not.
    skillWithAttributeUnique: uniqueIndex(
      'player_advancements_skill_with_attribute_unique',
    )
      .on(t.playerId, t.skillId, t.attributeValue)
      .where(sql`${t.skillId} IS NOT NULL AND ${t.attributeValue} IS NOT NULL`),
    skillWithoutAttributeUnique: uniqueIndex(
      'player_advancements_skill_without_attribute_unique',
    )
      .on(t.playerId, t.skillId)
      .where(sql`${t.skillId} IS NOT NULL AND ${t.attributeValue} IS NULL`),
    // A plain single-table check, like `trophies.ts`'s `groupOrLeague`: a
    // starting row has no sequence at all, so it must always leave
    // `advancementOrder` unset, regardless of what application code writes.
    startingHasNoOrder: check(
      'player_advancements_starting_has_no_order',
      sql`${t.source} != 'starting' OR ${t.advancementOrder} IS NULL`,
    ),
    skillOrCharacteristic: check(
      'player_advancements_skill_or_characteristic',
      sql`(${t.source} = 'characteristic' AND ${t.characteristic} IS NOT NULL AND ${t.skillId} IS NULL) OR (${t.source} <> 'characteristic' AND ${t.characteristic} IS NULL AND ${t.skillId} IS NOT NULL)`,
    ),
    characteristicHasNoSkillFields: check(
      'player_advancements_characteristic_has_no_skill_fields',
      sql`${t.source} <> 'characteristic' OR (${t.attributeValue} IS NULL AND ${t.isFreeExtra} = false)`,
    ),
    confirmedHasOrder: check(
      'player_advancements_confirmed_has_order',
      sql`${t.orderConfirmed} = false OR ${t.advancementOrder} IS NOT NULL`,
    ),
    // A row a source stops describing is retired by this flag, since tracked
    // rows cannot be deleted: a characteristic increase no longer reported,
    // or a recruited journeyman's starting Loner. A gained skill, free extra
    // or not, is never retired.
    removedKinds: check(
      'player_advancements_removed_kinds',
      sql`${t.removed} = false OR ${t.source} = 'characteristic' OR ${t.source} = 'starting'`,
    ),
  }),
});

export const playerAdvancements = playerAdvancementsTable.table;
export const playerAdvancementsHistory = playerAdvancementsTable.historyTable;

export type PlayerAdvancement = typeof playerAdvancements.$inferSelect;
export type NewPlayerAdvancement = typeof playerAdvancements.$inferInsert;

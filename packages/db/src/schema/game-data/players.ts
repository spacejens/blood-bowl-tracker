import { PLAYER_STATUSES } from '@blood-bowl-tracker/domain-enums';
import { boolean, integer, serial, varchar } from 'drizzle-orm/pg-core';

import { historyTrackedTable } from '../history';
import { gameData } from './pg-schema';
import { positions } from './positions';
import { teamEras } from './team-eras';

/**
 * See `PLAYER_STATUSES` in `@blood-bowl-tracker/domain-enums` for what each
 * value means.
 */
export const playerStatusEnum = gameData.enum('player_status', PLAYER_STATUSES);

const playersTable = historyTrackedTable({
  schema: gameData,
  name: 'players',
  columns: {
    id: serial('id').primaryKey(),
    name: varchar('name', { length: 255 }).notNull(),
    teamEraId: integer('team_era_id')
      .references(() => teamEras.id)
      .notNull(),
    positionId: integer('position_id')
      .references(() => positions.id)
      .notNull(),
    // A player's Star Player Points total, sourced independently of the
    // per-event `match_events.spp_value` sum. TP reports it directly: the live
    // import stores it as reported, the bulk import writes it with the
    // not-yet-imported SPP backed out. For BBL it is computed as `era-correct
    // event sum + spp_adjustment`: BBL's own published figure mixes award
    // rates across eras (its site recalculated pre-BB2020 totals at BB2020
    // rates), so it is never stored here directly. Nullable: NULL means no source has populated it.
    sppTotal: integer('spp_total'),
    // Star Player Points a player holds that their recorded match events
    // cannot explain — SPP granted outside the normal per-event flow.
    // Computed per source: BBL from its scraped career total minus a
    // forced-rate replay of the player's events (recovering the gap despite
    // BBL's site having recalculated older totals at BB2020 rates); TP from
    // its reported total minus the era-correct event sum. Never negative
    // (clamped to 0). Nullable, mirroring `spp_total`: NULL means not
    // computed; a number — including 0 — means computed and confirmed.
    sppAdjustment: integer('spp_adjustment'),
    // The player's unspent Star Player Points, stored only when known
    // exactly: NULL means "not known exactly", never an estimate. Written at
    // the end of every import by SppAdjustmentsService, together with
    // spp_total. Under fixed-threshold rules sets (CRP, CRP+, BB2016) it is
    // spp_total less the cost of the recorded advancements, kept only when
    // that cost is exact; under rules sets that price by kind (BB2020,
    // DB2021, BB2025) it is the figure the source reports, kept only when it
    // makes sense against the total reported beside it. Never derived from
    // the modelled unspent range.
    unspentSpp: integer('unspent_spp'),
    // The player's current status as their source reports it (see
    // `PLAYER_STATUSES`). Nullable with no default: NULL means no source has
    // reported a status, which is deliberately distinct from a known
    // 'active'. Unrelated to deaths derived from match events.
    status: playerStatusEnum('status'),
    // Whether the player is a journeyman: a temporary player drawn from a
    // basic position of the team's race, who has Loner for free while he
    // stays one (stored as a `starting` Loner row). Set and cleared by the
    // importers through the shared journeyman rule; a write that clears it
    // on a stored journeyman (a recruitment) also retires that Loner row.
    isJourneyman: boolean('is_journeyman').notNull().default(false),
    // The player's own current Move/Strength/Agility/Passing/Armour, as the
    // source reports them. Not merely a copy of the position's baseline:
    // both BBL and TP report a player's current values, and injuries and
    // advancements genuinely drive them away from that baseline.
    //
    // A player has exactly one current characteristic line, unlike a
    // position (one line per rules set, hence the separate
    // `position_rules_sets` table), so these live directly on the row. No
    // rules-set id is stored alongside them: an era can list several rules
    // sets in sequence, so nothing here can resolve one unambiguously —
    // whichever caller needs one for validation supplies it explicitly.
    //
    // The DEFAULT 0 on the four NOT NULL columns below (move, strength,
    // agility, armour) lets a player be stored without a characteristic line,
    // which a player upsert may omit: 0 then means "not known", and counts as
    // a gap (see INCOMPLETE_PLAYER_GAPS in game-rules). 0 is not a legal value
    // for any of those four under any rules set. This does NOT extend to
    // `passing`, which is nullable, has no default, and for which 0 is a real
    // value — see its own comment below.
    move: integer('move').notNull().default(0),
    strength: integer('strength').notNull().default(0),
    agility: integer('agility').notNull().default(0),
    // Nullable with no default, mirroring `position_rules_sets.passing`:
    // NULL permanently means "this player's rules set has no Passing
    // characteristic" (an asserted absence), never "not yet known". A stored
    // 0 is different again, and is a legitimate final value: the player
    // structurally cannot pass (a BB2020 Kroxigor or Ogre), which the
    // `plus_zero_legal` characteristic format renders as a bare "0".
    passing: integer('passing'),
    armour: integer('armour').notNull().default(0),
    // The player's CURRENTLY OUTSTANDING lasting injuries, as the source
    // reports them right now. Deliberately not derivable from match events:
    // `LASTING_INJURY_SUFFERED_TYPES` counts every lasting injury a player
    // has ever suffered, while newer rules sets let these be healed between
    // competitions, so "what happened" and "what is still outstanding" are
    // two different facts. Both BBL (its player page's free-text "Sustained
    // Injuries" field) and TP (`nigglingInjuries` / `canPlayNextGame`, plus
    // the `-1` entries of `attributeModifiers`, or a current-vs-template
    // characteristics diff for a roster stating none) publish the live state,
    // which is what these columns store.
    //
    // Unlike the characteristics columns above, the defaults here are NOT
    // temporary placeholders: false and 0 are permanently legitimate values
    // meaning "no lasting injury of this kind".
    missNextGame: boolean('miss_next_game').notNull().default(false),
    nigglingInjuryCount: integer('niggling_injury_count').notNull().default(0),
    // Each characteristic's currently outstanding reductions, not a tally of
    // every reduction ever suffered. For a TP roster that states its
    // modifiers, this is the number of `-1` entries. Otherwise it is the
    // EFFECTIVE, capped magnitude: the real distance between the stored
    // characteristic and the player's baseline, where a reduction the rules
    // absorbed (BBL's "-XX (no effect)": the stat is already at its floor, or
    // at the rules' max-reductions cap) is not counted.
    moveReductionCount: integer('move_reduction_count').notNull().default(0),
    strengthReductionCount: integer('strength_reduction_count')
      .notNull()
      .default(0),
    agilityReductionCount: integer('agility_reduction_count')
      .notNull()
      .default(0),
    passingReductionCount: integer('passing_reduction_count')
      .notNull()
      .default(0),
    armourReductionCount: integer('armour_reduction_count')
      .notNull()
      .default(0),
  },
});

export const players = playersTable.table;
export const playersHistory = playersTable.historyTable;

export type Player = typeof players.$inferSelect;
export type NewPlayer = typeof players.$inferInsert;

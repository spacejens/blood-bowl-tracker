import { or } from '@blood-bowl-tracker/db';
import type { SQL } from '@blood-bowl-tracker/db/test-helpers';
import { PgDialect } from '@blood-bowl-tracker/db/test-helpers';
import { describe, expect, it } from 'vitest';

import {
  INCOMPLETE_PLAYER_CRITERIA,
  UNEXPLAINED_PLAYER_CRITERIA,
} from './incomplete-player-criteria';

describe('INCOMPLETE_PLAYER_CRITERIA', () => {
  it('matches a zero MA/ST/AG/AV or a missing SPP total, SPP adjustment or status, never passing', () => {
    const query = new PgDialect().sqlToQuery(
      or(...INCOMPLETE_PLAYER_CRITERIA) as unknown as SQL,
    );

    expect(query.sql).toBe(
      '(("game_data"."players"."move" = $1) ' +
        'or ("game_data"."players"."strength" = $2) ' +
        'or ("game_data"."players"."agility" = $3) ' +
        'or ("game_data"."players"."armour" = $4) ' +
        'or (("game_data"."players"."spp_total" is null)) ' +
        'or (("game_data"."players"."spp_adjustment" is null)) ' +
        'or (("game_data"."players"."status" is null)))',
    );
    expect(query.params).toEqual([0, 0, 0, 0]);
  });
});

describe('UNEXPLAINED_PLAYER_CRITERIA', () => {
  it('matches a non-zero SPP adjustment of a player with a TP external id', () => {
    const query = new PgDialect().sqlToQuery(
      or(...UNEXPLAINED_PLAYER_CRITERIA) as unknown as SQL,
    );

    expect(query.sql).toBe(
      '("game_data"."players"."spp_adjustment" <> $1 and exists (' +
        'select 1 from "game_data"."players_external_ids" ' +
        'inner join "game_data"."external_systems" ' +
        'on "game_data"."external_systems"."id" = "game_data"."players_external_ids"."external_system_id" ' +
        'where "game_data"."players_external_ids"."player_id" = "game_data"."players"."id" ' +
        'and "game_data"."external_systems"."name" = $2))',
    );
    expect(query.params).toEqual([0, 'tourplay.net']);
  });
});
